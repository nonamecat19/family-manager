package store

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/services/family/db"
)

type Pool struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Pool { return &Pool{pool: pool} }

func (p *Pool) Queries() db.Querier { return db.New(p.pool) }

func (p *Pool) InTx(ctx context.Context, fn func(q db.Querier) error) error {
	return database.InTx(ctx, p.pool, p.bind, fn, database.ReadCommitted())
}

func (p *Pool) bind(tx pgx.Tx) db.Querier { return db.New(p.pool).WithTx(tx) }
