package journal

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/notes/db"
)

const RemovalsRemembered = 90 * 24 * time.Hour

const (
	KindNote     int16 = 1
	KindNotebook int16 = 2
)

type Change struct {
	Note     bool
	ID       int64
	Position int64
}

type Beginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

func Latest(ctx context.Context, conn db.DBTX, family pgtype.UUID) (int64, error) {
	latest, err := db.New(conn).LatestChangePosition(ctx, family)
	if err != nil {
		return 0, fmt.Errorf("latest change: %w", err)
	}
	return latest, nil
}

func Since(ctx context.Context, conn db.DBTX, family, user pgtype.UUID, after, caughtUp int64, limit int32) ([]Change, error) {
	rows, err := db.New(conn).ChangesSince(ctx, db.ChangesSinceParams{
		FamilyID: family,
		After:    after,
		UserID:   user,
		CaughtUp: caughtUp,
		RowLimit: limit,
	})
	if err != nil {
		return nil, fmt.Errorf("changes since %d: %w", after, err)
	}
	out := make([]Change, 0, len(rows))
	for _, row := range rows {
		out = append(out, Change{Note: row.Kind == KindNote, ID: row.EntityID, Position: row.Position})
	}
	return out, nil
}

func ForgetOldRemovals(ctx context.Context, conn Beginner, now time.Time) (int64, error) {
	var forgotten int64
	err := pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		q := db.New(tx)
		n, err := q.ForgetOldRemovals(ctx, pgconv.TimestampFrom(now.Add(-RemovalsRemembered)))
		if err != nil {
			return fmt.Errorf("forget old removals: %w", err)
		}
		if err := q.ForgetOrphanAudience(ctx); err != nil {
			return fmt.Errorf("forget orphan audience: %w", err)
		}
		forgotten = n
		return nil
	})
	return forgotten, err
}
