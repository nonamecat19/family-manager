package members

import (
	"context"
	"fmt"
	"log/slog"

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

	return m.store.InTx(ctx, func(q db.Querier) error {
		if _, err := q.CleanupSuggestionsOnFamilyMemberRemoved(ctx, db.CleanupSuggestionsOnFamilyMemberRemovedParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("delete capture suggestions: %w", err)
		}
		if _, err := q.CleanupCapturedNotificationsOnFamilyMemberRemoved(ctx, db.CleanupCapturedNotificationsOnFamilyMemberRemovedParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("delete captured notifications: %w", err)
		}
		if _, err := q.CleanupOnFamilyMemberRemoved(ctx, db.CleanupOnFamilyMemberRemovedParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("delete notification tombstones: %w", err)
		}
		if _, err := q.CleanupPrefillRulesOnFamilyMemberRemoved(ctx, db.CleanupPrefillRulesOnFamilyMemberRemovedParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("delete prefill rules: %w", err)
		}
		if _, err := q.CleanupCaptureSettingsOnFamilyMemberRemoved(ctx, db.CleanupCaptureSettingsOnFamilyMemberRemovedParams{FamilyID: familyID, UserID: userID}); err != nil {
			return fmt.Errorf("delete capture settings: %w", err)
		}
		return nil
	})
}
