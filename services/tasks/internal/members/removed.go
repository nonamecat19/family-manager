package members

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/tasks/db"
)

const claimTimeout = 60 * time.Second

var (
	staleAfter  = float64(claimTimeout.Seconds())
	errInFlight = errors.New("event is being handled by another delivery")
)

type Bus interface {
	SubscribeWith(ctx context.Context, subject events.Subject, durable string, h events.Handler, opts events.SubscribeOptions) (func(), error)
}

type Transaction interface {
	InTx(ctx context.Context, fn func(q db.Querier) error) error
}

type MembershipQueries interface {
	ClaimEvent(context.Context, db.ClaimEventParams) (int64, error)
	EventStatus(context.Context, string) (string, error)
	ReleaseEvent(context.Context, string) error
	EnsureMembershipState(context.Context, db.EnsureMembershipStateParams) error
	GetMembershipStateForUpdate(context.Context, db.GetMembershipStateForUpdateParams) (db.MembershipState, error)
	UpdateMembershipState(context.Context, db.UpdateMembershipStateParams) error
	UpsertKnownMemberGeneration(context.Context, db.UpsertKnownMemberGenerationParams) error
	DeleteKnownMemberGeneration(context.Context, db.DeleteKnownMemberGenerationParams) error
	DeleteTaskAssigneesGeneration(context.Context, db.DeleteTaskAssigneesGenerationParams) error
	DeletePendingRemindersGeneration(context.Context, db.DeletePendingRemindersGenerationParams) error
	DeleteDigestSendsGeneration(context.Context, db.DeleteDigestSendsGenerationParams) error
	DeleteGoogleConnectionGeneration(context.Context, db.DeleteGoogleConnectionGenerationParams) error
	DeleteCalendarLinksGeneration(context.Context, db.DeleteCalendarLinksGenerationParams) error
	CompleteEvent(context.Context, string) error
}

type MemberRemoved struct {
	q   MembershipQueries
	tx  Transaction
	log *slog.Logger
}

func New(q MembershipQueries, log *slog.Logger) *MemberRemoved {
	return NewWithStore(q, nil, log)
}

func NewWithStore(q MembershipQueries, tx Transaction, log *slog.Logger) *MemberRemoved {
	return &MemberRemoved{q: q, tx: tx, log: log}
}

func (m *MemberRemoved) Subscribe(ctx context.Context, bus Bus) (func(), error) {
	if m.tx == nil {
		return nil, errors.New("membership consumer requires transaction support")
	}
	stops := make([]func(), 0, 2)
	for _, sub := range []struct {
		subject events.Subject
		durable string
	}{
		{events.SubjectFamilyMemberJoined, "tasks-member-joined"},
		{events.SubjectFamilyMemberRemoved, "tasks-member-removed"},
	} {
		stop, err := bus.SubscribeWith(ctx, sub.subject, sub.durable, m.Handle, events.SubscribeOptions{Heartbeat: 10 * time.Second})
		if err != nil {
			for _, done := range stops {
				done()
			}
			return nil, err
		}
		stops = append(stops, stop)
	}
	return func() {
		for _, stop := range stops {
			stop()
		}
	}, nil
}

func (m *MemberRemoved) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	var familyID, userID string
	var revision, generation int64
	switch subject {
	case events.SubjectFamilyMemberJoined:
		var ev familyv1.MemberJoinedEvent
		if err := proto.Unmarshal(payload, &ev); err != nil {
			return m.badPayload(ctx, subject, err)
		}
		familyID, userID, revision, generation = ev.GetFamilyId(), ev.GetUserId(), ev.GetRevision(), ev.GetMembershipGeneration()
	case events.SubjectFamilyMemberRemoved:
		var ev familyv1.MemberRemovedEvent
		if err := proto.Unmarshal(payload, &ev); err != nil {
			return m.badPayload(ctx, subject, err)
		}
		familyID, userID, revision, generation = ev.GetFamilyId(), ev.GetUserId(), ev.GetRevision(), ev.GetMembershipGeneration()
	default:
		return fmt.Errorf("unsupported membership subject %q", subject)
	}
	f, u, ok := uuids(familyID, userID)
	if !ok || revision <= 0 || generation < 0 {
		m.log.ErrorContext(ctx, "membership event has invalid identifiers or revision", slog.String("subject", string(subject)))
		return nil
	}

	id := eventID(subject, payload)
	claimed, err := m.claim(ctx, id, subject)
	if err != nil || !claimed {
		return err
	}
	err = m.tx.InTx(ctx, func(full db.Querier) error {
		q := MembershipQueries(full)
		if err := q.EnsureMembershipState(ctx, db.EnsureMembershipStateParams{FamilyID: f, UserID: u}); err != nil {
			return fmt.Errorf("ensure membership state: %w", err)
		}
		state, err := q.GetMembershipStateForUpdate(ctx, db.GetMembershipStateForUpdateParams{FamilyID: f, UserID: u})
		if err != nil {
			return fmt.Errorf("lock membership state: %w", err)
		}
		if revision > state.Revision {
			active := subject == events.SubjectFamilyMemberJoined
			if err := q.UpdateMembershipState(ctx, db.UpdateMembershipStateParams{FamilyID: f, UserID: u, Revision: revision, Generation: generation, Active: active}); err != nil {
				return fmt.Errorf("update membership state: %w", err)
			}
			if active {
				if err := q.UpsertKnownMemberGeneration(ctx, db.UpsertKnownMemberGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("upsert known member: %w", err)
				}
			} else {
				if err := q.DeleteKnownMemberGeneration(ctx, db.DeleteKnownMemberGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete known member: %w", err)
				}
				if err := q.DeleteTaskAssigneesGeneration(ctx, db.DeleteTaskAssigneesGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete task assignees: %w", err)
				}
				if err := q.DeletePendingRemindersGeneration(ctx, db.DeletePendingRemindersGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete reminders: %w", err)
				}
				if err := q.DeleteDigestSendsGeneration(ctx, db.DeleteDigestSendsGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete digest sends: %w", err)
				}
				if err := q.DeleteGoogleConnectionGeneration(ctx, db.DeleteGoogleConnectionGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete Google connection: %w", err)
				}
				if err := q.DeleteCalendarLinksGeneration(ctx, db.DeleteCalendarLinksGenerationParams{FamilyID: f, UserID: u, MembershipGeneration: generation}); err != nil {
					return fmt.Errorf("delete calendar links: %w", err)
				}
			}
		}
		return q.CompleteEvent(ctx, id)
	})
	if err != nil {
		if releaseErr := m.q.ReleaseEvent(context.WithoutCancel(ctx), id); releaseErr != nil {
			m.log.WarnContext(ctx, "could not release membership event claim", slog.String("error", releaseErr.Error()))
		}
		return fmt.Errorf("apply membership event: %w", err)
	}
	return nil
}

func (m *MemberRemoved) badPayload(ctx context.Context, subject events.Subject, err error) error {
	m.log.ErrorContext(ctx, "bad membership event payload", slog.String("subject", string(subject)), slog.String("error", err.Error()))
	return nil
}

func (m *MemberRemoved) claim(ctx context.Context, id string, subject events.Subject) (bool, error) {
	rows, err := m.q.ClaimEvent(ctx, db.ClaimEventParams{EventID: id, Subject: string(subject), StaleAfterSeconds: staleAfter})
	if err != nil {
		return false, fmt.Errorf("claim event: %w", err)
	}
	if rows > 0 {
		return true, nil
	}
	status, err := m.q.EventStatus(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, errInFlight
	}
	if err != nil {
		return false, fmt.Errorf("event status: %w", err)
	}
	if status == "done" {
		return false, nil
	}
	return false, errInFlight
}

func eventID(subject events.Subject, payload []byte) string {
	sum := sha256.New()
	sum.Write([]byte(subject))
	sum.Write([]byte{0})
	sum.Write(payload)
	return hex.EncodeToString(sum.Sum(nil))
}

func uuids(familyID, userID string) (pgtype.UUID, pgtype.UUID, bool) {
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
