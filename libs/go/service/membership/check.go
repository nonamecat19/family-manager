package membership

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type Revision struct {
	Revision int64
	Removed  bool
}

type Lookup func(ctx context.Context, family, user pgtype.UUID) (Revision, error)

func Ended(ctx context.Context, lookup Lookup, family, user pgtype.UUID, generation int64) (bool, error) {
	revision, err := lookup(ctx, family, user)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return revision.Removed && revision.Revision > generation, nil
}

func (l Lookup) Ended(ctx context.Context, family, user pgtype.UUID, generation int64) (bool, error) {
	return Ended(ctx, l, family, user, generation)
}
