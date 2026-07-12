package database

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
)

type fakeTx struct {
	pgx.Tx
	commitErr error
	calls     []string
}

func (t *fakeTx) Commit(context.Context) error {
	t.calls = append(t.calls, "commit")
	return t.commitErr
}

func (t *fakeTx) Rollback(context.Context) error {
	t.calls = append(t.calls, "rollback")
	return nil
}

type fakeBeginner struct {
	tx       *fakeTx
	err      error
	opts     []pgx.TxOptions
	contexts []context.Context
}

func (b *fakeBeginner) BeginTx(ctx context.Context, opts pgx.TxOptions) (pgx.Tx, error) {
	b.opts = append(b.opts, opts)
	b.contexts = append(b.contexts, ctx)
	if b.err != nil {
		return nil, b.err
	}
	return b.tx, nil
}

type boundQueries struct{ tx pgx.Tx }

func bind(tx pgx.Tx) boundQueries { return boundQueries{tx: tx} }

func equalCalls(t *testing.T, got []string, want ...string) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("calls = %v, want %v", got, want)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Fatalf("calls = %v, want %v", got, want)
		}
	}
}

func TestInTxCommitsAndHandsTheBoundTransactionToFn(t *testing.T) {
	tx := &fakeTx{}
	pool := &fakeBeginner{tx: tx}
	type key struct{}
	ctx := context.WithValue(context.Background(), key{}, "v")
	var got boundQueries
	err := InTx(ctx, pool, bind, func(q boundQueries) error {
		got = q
		return nil
	})
	if err != nil {
		t.Fatalf("InTx: %v", err)
	}
	if got.tx != tx {
		t.Fatal("fn did not receive queries bound to the transaction")
	}
	if pool.contexts[0] != ctx {
		t.Fatal("BeginTx did not receive the caller's context")
	}
	equalCalls(t, tx.calls, "commit", "rollback")
}

func TestInTxDefaultsToTheZeroTxOptions(t *testing.T) {
	pool := &fakeBeginner{tx: &fakeTx{}}
	if err := InTx(context.Background(), pool, bind, func(boundQueries) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if pool.opts[0] != (pgx.TxOptions{}) {
		t.Fatalf("options = %+v, want the zero value pool.Begin uses", pool.opts[0])
	}
}

func TestInTxAppliesIsolationOptions(t *testing.T) {
	pool := &fakeBeginner{tx: &fakeTx{}}
	if err := InTx(context.Background(), pool, bind, func(boundQueries) error { return nil }, ReadCommitted()); err != nil {
		t.Fatal(err)
	}
	if pool.opts[0] != (pgx.TxOptions{IsoLevel: pgx.ReadCommitted}) {
		t.Fatalf("options = %+v, want read committed", pool.opts[0])
	}
	pool = &fakeBeginner{tx: &fakeTx{}}
	if err := InTx(context.Background(), pool, bind, func(boundQueries) error { return nil },
		ReadCommitted(), WithIsoLevel(pgx.Serializable)); err != nil {
		t.Fatal(err)
	}
	if pool.opts[0].IsoLevel != pgx.Serializable {
		t.Fatalf("iso level = %q, want the last option to win", pool.opts[0].IsoLevel)
	}
}

func TestInTxWrapsABeginFailure(t *testing.T) {
	cause := errors.New("pool closed")
	called := false
	err := InTx(context.Background(), &fakeBeginner{err: cause}, bind, func(boundQueries) error {
		called = true
		return nil
	})
	if !errors.Is(err, cause) || err.Error() != "begin: pool closed" {
		t.Fatalf("err = %v, want begin: pool closed", err)
	}
	if called {
		t.Fatal("fn ran without a transaction")
	}
}

func TestInTxReturnsFnErrorUnwrappedAndRollsBack(t *testing.T) {
	tx := &fakeTx{}
	cause := errors.New("conflict")
	err := InTx(context.Background(), &fakeBeginner{tx: tx}, bind, func(boundQueries) error { return cause })
	if !errors.Is(err, cause) || err.Error() != "conflict" {
		t.Fatalf("err = %v, want the fn error itself", err)
	}
	equalCalls(t, tx.calls, "rollback")
}

func TestInTxWrapsACommitFailure(t *testing.T) {
	cause := errors.New("serialization failure")
	tx := &fakeTx{commitErr: cause}
	err := InTx(context.Background(), &fakeBeginner{tx: tx}, bind, func(boundQueries) error { return nil })
	if !errors.Is(err, cause) || err.Error() != "commit: serialization failure" {
		t.Fatalf("err = %v, want commit: serialization failure", err)
	}
	equalCalls(t, tx.calls, "commit", "rollback")
}

func TestInTxRollsBackWhenFnPanics(t *testing.T) {
	tx := &fakeTx{}
	defer func() {
		if recover() == nil {
			t.Fatal("panic was swallowed")
		}
		equalCalls(t, tx.calls, "rollback")
	}()
	_ = InTx(context.Background(), &fakeBeginner{tx: tx}, bind, func(boundQueries) error { panic("boom") })
}

func TestInTxAgainstPostgres(t *testing.T) {
	ctx := context.Background()
	pool, err := Connect(ctx, Config{URL: scratchDatabase(t)})
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, "CREATE TABLE tx_probe (id INT PRIMARY KEY)"); err != nil {
		t.Fatal(err)
	}
	bindTx := func(tx pgx.Tx) pgx.Tx { return tx }

	rollback := errors.New("roll back")
	err = InTx(ctx, pool, bindTx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "INSERT INTO tx_probe VALUES (1)"); err != nil {
			return err
		}
		return rollback
	})
	if !errors.Is(err, rollback) || err.Error() != "roll back" {
		t.Fatalf("err = %v, want the fn error", err)
	}
	if err := InTx(ctx, pool, bindTx, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "INSERT INTO tx_probe VALUES (2)")
		return err
	}); err != nil {
		t.Fatal(err)
	}
	rows, err := pool.Query(ctx, "SELECT id FROM tx_probe ORDER BY id")
	if err != nil {
		t.Fatal(err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int32])
	if err != nil {
		t.Fatal(err)
	}
	if len(ids) != 1 || ids[0] != 2 {
		t.Fatalf("rows = %v, want only the committed insert", ids)
	}

	for _, tc := range []struct {
		opts []TxOption
		want string
	}{
		{nil, "read committed"},
		{[]TxOption{ReadCommitted()}, "read committed"},
		{[]TxOption{WithIsoLevel(pgx.RepeatableRead)}, "repeatable read"},
		{[]TxOption{WithIsoLevel(pgx.Serializable)}, "serializable"},
	} {
		var level string
		if err := InTx(ctx, pool, bindTx, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, "SHOW transaction_isolation").Scan(&level)
		}, tc.opts...); err != nil {
			t.Fatal(err)
		}
		if level != tc.want {
			t.Errorf("isolation = %q, want %q", level, tc.want)
		}
	}
}
