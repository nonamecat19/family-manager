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

type Store interface {
	InTx(context.Context, func(db.Querier) error) error
}

type MemberRemoved struct {
	store Store
	log   *slog.Logger
}

func NewMemberRemoved(store Store, log *slog.Logger) *MemberRemoved {
	return &MemberRemoved{store: store, log: log}
}

func (m *MemberRemoved) Handle(ctx context.Context, subject events.Subject, payload []byte) error {
	if subject != events.SubjectFamilyMemberRemoved {
		m.log.ErrorContext(ctx, "member removed: unexpected subject")
		return nil
	}

	var event familyv1.MemberRemovedEvent
	if err := proto.Unmarshal(payload, &event); err != nil {
		m.log.ErrorContext(ctx, "member removed: invalid event payload")
		return nil
	}

	familyID, err := pgconv.UUID(event.GetFamilyId())
	if err != nil {
		m.log.ErrorContext(ctx, "member removed: invalid family id")
		return nil
	}
	userID, err := pgconv.UUID(event.GetUserId())
	if err != nil {
		m.log.ErrorContext(ctx, "member removed: invalid user id")
		return nil
	}
	if event.GetRevision() <= 0 || event.GetMembershipGeneration() < 0 {
		m.log.ErrorContext(ctx, "member removed: invalid membership revision")
		return nil
	}

	return m.store.InTx(ctx, func(q db.Querier) error {
		state, err := q.ApplyCaptureMemberRemoved(ctx, db.ApplyCaptureMemberRemovedParams{
			FamilyID: familyID, UserID: userID, Revision: event.GetRevision(), MembershipGeneration: event.GetMembershipGeneration(),
		})
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			current, err := q.LockCaptureMembership(ctx, db.LockCaptureMembershipParams{
				FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration(),
			})
			if err != nil {
				return fmt.Errorf("read newer membership: %w", err)
			}
			if current.MembershipGeneration <= event.GetMembershipGeneration() {
				return nil
			}
		case err != nil:
			return fmt.Errorf("apply member removal revision: %w", err)
		case state.MembershipGeneration != event.GetMembershipGeneration() || state.Active:
			return nil
		}
		if _, err := q.CleanupCaptureGenerationOnMemberRemoved(ctx, db.CleanupCaptureGenerationOnMemberRemovedParams{FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration()}); err != nil {
			return fmt.Errorf("delete capture suggestions: %w", err)
		}
		if _, err := q.CleanupCapturedGenerationOnMemberRemoved(ctx, db.CleanupCapturedGenerationOnMemberRemovedParams{FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration()}); err != nil {
			return fmt.Errorf("delete captured notifications: %w", err)
		}
		if _, err := q.CleanupDeletedKeysGenerationOnMemberRemoved(ctx, db.CleanupDeletedKeysGenerationOnMemberRemovedParams{FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration()}); err != nil {
			return fmt.Errorf("delete notification tombstones: %w", err)
		}
		if _, err := q.CleanupPrefillGenerationOnMemberRemoved(ctx, db.CleanupPrefillGenerationOnMemberRemovedParams{FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration()}); err != nil {
			return fmt.Errorf("delete prefill rules: %w", err)
		}
		if _, err := q.CleanupSettingsGenerationOnMemberRemoved(ctx, db.CleanupSettingsGenerationOnMemberRemovedParams{FamilyID: familyID, UserID: userID, MembershipGeneration: event.GetMembershipGeneration()}); err != nil {
			return fmt.Errorf("delete capture settings: %w", err)
		}
		return nil
	})
}
