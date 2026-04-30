package store

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nnc/family-manager/services/finance/db"
)

const MemberLockTimeout = "5s"

const lockNotAvailable = "55P03"

func LockMember(ctx context.Context, q db.Querier, arg db.LockMemberParams) error {
	previous, err := q.GetLockTimeout(ctx)
	if err != nil {
		return fmt.Errorf("get lock timeout: %w", err)
	}
	if err := q.SetLockTimeout(ctx, MemberLockTimeout); err != nil {
		return fmt.Errorf("set lock timeout: %w", err)
	}
	if err := q.LockMember(ctx, arg); err != nil {
		return err
	}
	if err := q.SetLockTimeout(ctx, previous); err != nil {
		return fmt.Errorf("restore lock timeout: %w", err)
	}
	return nil
}

func IsLockTimeout(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == lockNotAvailable
}
