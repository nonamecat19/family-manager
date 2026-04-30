package projection

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"

	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

type Bus interface {
	Subscribe(ctx context.Context, subject events.Subject, durable string, h events.Handler) (func(), error)
}

type Tx interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type Members struct {
	tx  Tx
	log *slog.Logger

	retryWait time.Duration
}

func NewMembers(tx Tx, log *slog.Logger) *Members {
	if log == nil {
		log = slog.Default()
	}
	return &Members{tx: tx, log: log, retryWait: time.Second}
}

func (m *Members) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	joined, err := bus.Subscribe(ctx, events.SubjectFamilyMemberJoined, "finance-members-joined", m.Handle)
	if err != nil {
		return nil, err
	}
	removed, err := bus.Subscribe(ctx, events.SubjectFamilyMemberRemoved, "finance-members-removed", m.Handle)
	if err != nil {
		joined()
		return nil, err
	}
	return func() {
		joined()
		removed()
	}, nil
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
	switch subject {
	case events.SubjectFamilyMemberJoined:
		var ev familyv1.MemberJoinedEvent
		if err := proto.Unmarshal(payload, &ev); err != nil {
			m.log.ErrorContext(ctx, "member joined: bad payload", slog.String("error", err.Error()))
			return nil
		}
		return m.joined(ctx, &ev)
	case events.SubjectFamilyMemberRemoved:
		var ev familyv1.MemberRemovedEvent
		if err := proto.Unmarshal(payload, &ev); err != nil {
			m.log.ErrorContext(ctx, "member removed: bad payload", slog.String("error", err.Error()))
			return nil
		}
		return m.removed(ctx, &ev)
	default:
		return nil
	}
}

func (m *Members) joined(ctx context.Context, ev *familyv1.MemberJoinedEvent) error {
	familyID, userID, ok := ids(ev.GetFamilyId(), ev.GetUserId())
	if !ok {
		m.log.ErrorContext(ctx, "member joined: ids are not uuids",
			slog.String("family_id", ev.GetFamilyId()), slog.String("user_id", ev.GetUserId()))
		return nil
	}
	if ev.GetRevision() <= 0 {
		m.log.ErrorContext(ctx, "member joined: revision is not positive", slog.Int64("revision", ev.GetRevision()))
		return nil
	}
	err := m.tx.InTx(ctx, func(q db.Querier) error {
		if err := store.LockMember(ctx, q, db.LockMemberParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("lock member: %w", err)
		}
		if _, err := q.ApplyMemberJoined(ctx, db.ApplyMemberJoinedParams{
			FamilyID: familyID,
			UserID:   userID,
			Revision: ev.GetRevision(),
			Role:     roleFromProto(ev.GetRole()),
		}); err != nil {
			return fmt.Errorf("apply member join: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	m.log.InfoContext(ctx, "member projected", slog.String("user_id", ev.GetUserId()))
	return nil
}

func (m *Members) removed(ctx context.Context, ev *familyv1.MemberRemovedEvent) error {
	familyID, userID, ok := ids(ev.GetFamilyId(), ev.GetUserId())
	if !ok {
		m.log.ErrorContext(ctx, "member removed: ids are not uuids",
			slog.String("family_id", ev.GetFamilyId()), slog.String("user_id", ev.GetUserId()))
		return nil
	}
	if ev.GetRevision() <= 0 {
		m.log.ErrorContext(ctx, "member removed: revision is not positive", slog.Int64("revision", ev.GetRevision()))
		return nil
	}
	return m.tx.InTx(ctx, func(q db.Querier) error {
		if err := store.LockMember(ctx, q, db.LockMemberParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("lock member: %w", err)
		}
		if _, err := q.ApplyMemberRemoved(ctx, db.ApplyMemberRemovedParams{
			FamilyID: familyID,
			UserID:   userID,
			Revision: ev.GetRevision(),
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

func ids(familyID, userID string) (pgtype.UUID, pgtype.UUID, bool) {
	f, err := pgconv.UUID(familyID)
	if err != nil {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	u, err := pgconv.UUID(userID)
	if err != nil {
		return pgtype.UUID{}, pgtype.UUID{}, false
	}
	return f, u, true
}
