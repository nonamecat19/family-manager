package projection

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/service/membership"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

type Bus = membership.Bus

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type Members struct {
	tx         Tx
	log        *slog.Logger
	projection *membership.Projection

	retryWait time.Duration
}

func NewMembers(tx Tx, log *slog.Logger) *Members {
	if log == nil {
		log = slog.Default()
	}
	m := &Members{tx: tx, log: log, retryWait: time.Second}
	m.projection = membership.New(membership.Options{
		DurableJoined:  "finance-members-joined",
		DurableRemoved: "finance-members-removed",
		Apply:          m.apply,
		OnSkip:         m.skip,
		Log:            log,
	})
	return m
}

func (m *Members) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	return m.projection.Subscribe(ctx, bus)
}

const maxSubscribeWait = 30 * time.Second

func (m *Members) Run(ctx context.Context, bus Bus) {
	wait := m.retryWait
	for {
		stop, err := m.Subscribe(ctx, bus)
		if err == nil {
			<-ctx.Done()
			stop()
			return
		}
		if ctx.Err() != nil {
			return
		}
		m.log.WarnContext(ctx, "member projection not subscribed, retrying", slog.String("error", err.Error()))
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = min(wait*2, maxSubscribeWait)
	}
}

func (m *Members) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	return m.projection.Handle(ctx, subject, payload)
}

func (m *Members) skip(ctx context.Context, s *membership.Skip) {
	event := "member joined"
	if s.Subject == events.SubjectFamilyMemberRemoved {
		event = "member removed"
	}
	switch s.Reason {
	case membership.SkipBadPayload:
		m.log.ErrorContext(ctx, event+": bad payload", slog.String("error", s.Err.Error()))
	case membership.SkipBadFamilyID, membership.SkipBadUserID:
		m.log.ErrorContext(ctx, event+": ids are not uuids",
			slog.String("family_id", s.FamilyID), slog.String("user_id", s.UserID))
	default:
		m.log.ErrorContext(ctx, event+": revision is not positive", slog.Int64("revision", s.Revision))
	}
}

func (m *Members) apply(ctx context.Context, c membership.Change) error {
	if c.Removed {
		return m.removed(ctx, c)
	}
	return m.joined(ctx, c)
}

func (m *Members) joined(ctx context.Context, c membership.Change) error {
	ev, _ := c.Event.(*familyv1.MemberJoinedEvent)
	err := m.tx.InTx(ctx, func(q db.Querier) error {
		if err := store.LockMember(ctx, q, db.LockMemberParams{FamilyID: c.Family, UserID: c.User}); err != nil {
			return fmt.Errorf("lock member: %w", err)
		}
		if _, err := q.ApplyMemberJoined(ctx, db.ApplyMemberJoinedParams{
			FamilyID: c.Family,
			UserID:   c.User,
			Revision: c.Revision,
			Role:     roleFromProto(ev.GetRole()),
		}); err != nil {
			return fmt.Errorf("apply member join: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	m.log.InfoContext(ctx, "member projected", slog.String("user_id", c.UserID))
	return nil
}

func (m *Members) removed(ctx context.Context, c membership.Change) error {
	return m.tx.InTx(ctx, func(q db.Querier) error {
		if err := store.LockMember(ctx, q, db.LockMemberParams{FamilyID: c.Family, UserID: c.User}); err != nil {
			return fmt.Errorf("lock member: %w", err)
		}
		if _, err := q.ApplyMemberRemoved(ctx, db.ApplyMemberRemovedParams{
			FamilyID: c.Family,
			UserID:   c.User,
			Revision: c.Revision,
		}); err != nil {
			return fmt.Errorf("apply member removal: %w", err)
		}
		return nil
	})
}

func roleFromProto(role familyv1.Role) string {
	if role == familyv1.Role_ROLE_ADMIN {
		return "owner"
	}
	return "member"
}
