package database

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

type TxBeginner interface {
	BeginTx(ctx context.Context, opts pgx.TxOptions) (pgx.Tx, error)
}

type TxOption func(*pgx.TxOptions)

func WithIsoLevel(level pgx.TxIsoLevel) TxOption {
	return func(o *pgx.TxOptions) { o.IsoLevel = level }
}

func ReadCommitted() TxOption { return WithIsoLevel(pgx.ReadCommitted) }

func InTx[Q any](ctx context.Context, pool TxBeginner, bind func(pgx.Tx) Q, fn func(Q) error, opts ...TxOption) error {
	var txOpts pgx.TxOptions
	for _, opt := range opts {
		opt(&txOpts)
	}
	tx, err := pool.BeginTx(ctx, txOpts)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := fn(bind(tx)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return nil
}
