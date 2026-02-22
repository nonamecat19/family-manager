package members

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/nnc/family-manager/libs/go/service/membership"
	"github.com/nnc/family-manager/services/recipes/db"
)

type Bus = membership.Bus

type Projection = membership.Projection

func New(q db.Querier, log *slog.Logger) *Projection {
	return membership.New(membership.Options{
		DurableJoined:  "recipes-members-joined",
		DurableRemoved: "recipes-members-removed",
		Apply: func(ctx context.Context, c membership.Change) error {
			if _, err := q.ApplyMemberRevision(ctx, db.ApplyMemberRevisionParams{
				FamilyID: c.Family,
				UserID:   c.User,
				Revision: c.Revision,
				Removed:  c.Removed,
			}); err != nil {
				return fmt.Errorf("apply member revision: %w", err)
			}
			return nil
		},
		Log: log,
	})
}
