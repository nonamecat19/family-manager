package handler_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	dbfs "github.com/nnc/family-manager/services/finance/internal/db"
	"github.com/nnc/family-manager/services/finance/internal/handler"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

type failingSave struct{ db.Querier }

func (failingSave) SaveCommandResult(context.Context, db.SaveCommandResultParams) error {
	return errors.New("connection lost")
}

type failingStore struct{ *store.Pool }

func (f failingStore) InTx(ctx context.Context, fn func(db.Querier) error) error {
	return f.Pool.InTx(ctx, func(q db.Querier) error { return fn(failingSave{q}) })
}

func TestCommandIdempotencyAgainstPostgres(t *testing.T) {
	url := os.Getenv("FINANCE_TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("FINANCE_TEST_DATABASE_URL not set")
		}
		t.Skip("FINANCE_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := database.Migrate(ctx, pool, dbfs.Migrations, dbfs.MigrationsDir); err != nil {
		t.Fatal(err)
	}

	var family, user string
	if err := pool.QueryRow(ctx, "SELECT gen_random_uuid()::text, gen_random_uuid()::text").Scan(&family, &user); err != nil {
		t.Fatal(err)
	}
	caller := fmauth.WithClaims(ctx, &fmauth.Claims{UserID: user, FamilyID: family, Email: "a@example.test"})

	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	if _, err := h.BootstrapHousehold(caller, connect.NewRequest(&financev1.BootstrapHouseholdRequest{
		IdempotencyKey: "boot",
	})); err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	account, err := h.CreateAccount(caller, connect.NewRequest(&financev1.CreateAccountRequest{
		Name: "Cash", IdempotencyKey: "account",
	}))
	if err != nil {
		t.Fatalf("account: %v", err)
	}
	command := func(key string) *connect.Request[financev1.CreateTransactionRequest] {
		return connect.NewRequest(&financev1.CreateTransactionRequest{
			Type:      financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
			AccountId: account.Msg.Account.Id, Amount: &financev1.Money{AmountMinor: 100},
			IdempotencyKey: key,
		})
	}
	count := func() int {
		var n int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM transactions WHERE family_id = $1", family).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	broken := handler.New(handler.Options{Queries: st.Queries(), Tx: failingStore{st}})
	if _, err := broken.CreateTransaction(caller, command("lost")); err == nil {
		t.Fatal("expected the failed save to surface")
	}
	if n := count(); n != 0 {
		t.Fatalf("transactions after a failed save = %d, want the write rolled back", n)
	}

	var wg sync.WaitGroup
	ids := make([]string, 8)
	errs := make([]error, 8)
	for i := range ids {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, err := h.CreateTransaction(caller, command("once"))
			errs[i] = err
			if err == nil {
				ids[i] = res.Msg.Transaction.Id
			}
		}()
	}
	wg.Wait()
	for i := range ids {
		if errs[i] != nil {
			t.Fatalf("call %d: %v", i, errs[i])
		}
		if ids[i] != ids[0] {
			t.Fatalf("call %d returned %s, want %s", i, ids[i], ids[0])
		}
	}
	if n := count(); n != 1 {
		t.Fatalf("transactions = %d, want 1", n)
	}
}
