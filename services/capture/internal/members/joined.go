package members

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

type MemberJoined struct {
	store Store
	log   *slog.Logger
}

func NewMemberJoined(store Store, log *slog.Logger) *MemberJoined {
	return &MemberJoined{store: store, log: log}
}

func (m *MemberJoined) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	if subject != events.SubjectFamilyMemberJoined {
		m.log.ErrorContext(ctx, "member joined: unexpected subject")
		return nil
	}
	var event familyv1.MemberJoinedEvent
	if err := proto.Unmarshal(payload, &event); err != nil {
		m.log.ErrorContext(ctx, "member joined: invalid event payload")
		return nil
	}
	familyID, err := pgconv.UUID(event.GetFamilyId())
	if err != nil {
		m.log.ErrorContext(ctx, "member joined: invalid family id")
		return nil
	}
	userID, err := pgconv.UUID(event.GetUserId())
	if err != nil {
		m.log.ErrorContext(ctx, "member joined: invalid user id")
		return nil
	}
	if event.GetRevision() <= 0 || event.GetMembershipGeneration() <= 0 {
		m.log.ErrorContext(ctx, "member joined: invalid membership revision")
		return nil
	}
	return m.store.InTx(ctx, func(q db.Querier) error {
		_, err := q.ApplyCaptureMemberJoined(ctx, db.ApplyCaptureMemberJoinedParams{
			FamilyID: familyID, UserID: userID, Revision: event.GetRevision(), MembershipGeneration: event.GetMembershipGeneration(),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("apply member joined revision: %w", err)
		}
		return nil
	})
}
