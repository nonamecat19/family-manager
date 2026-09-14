package handler_test

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	dbfs "github.com/nnc/family-manager/services/family/internal/db"
	"github.com/nnc/family-manager/services/family/internal/handler"
	"github.com/nnc/family-manager/services/family/internal/store"
)

type slowCount struct{ db.Querier }

func (s slowCount) CountAdmins(ctx context.Context, familyID pgtype.UUID) (int64, error) {
	n, err := s.Querier.CountAdmins(ctx, familyID)
	time.Sleep(200 * time.Millisecond)
	return n, err
}

type slowStore struct{ *store.Pool }

func (s slowStore) InTx(ctx context.Context, fn func(db.Querier) error) error {
	return s.Pool.InTx(ctx, func(q db.Querier) error { return fn(slowCount{q}) })
}

func TestConcurrentAdminsCannotBothLeaveAgainstPostgres(t *testing.T) {
	url := os.Getenv("FAMILY_TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("FAMILY_TEST_DATABASE_URL not set")
		}
		t.Skip("FAMILY_TEST_DATABASE_URL not set")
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

	var admins [2]string
	var member, family string
	if err := pool.QueryRow(ctx, "SELECT gen_random_uuid()::text, gen_random_uuid()::text, gen_random_uuid()::text").
		Scan(&admins[0], &admins[1], &member); err != nil {
		t.Fatal(err)
	}
	st := store.New(pool)
	created, err := st.Queries().CreateFamily(ctx, db.CreateFamilyParams{Name: "Race", OwnerUserID: pgconv.MustUUID(admins[0])})
	if err != nil {
		t.Fatal(err)
	}
	family = pgconv.UUIDString(created.ID)
	for user, role := range map[string]string{admins[0]: "admin", admins[1]: "admin", member: "member"} {
		if _, err := st.Queries().AddMember(ctx, db.AddMemberParams{
			FamilyID: created.ID, UserID: pgconv.MustUUID(user), DisplayName: user, Email: user + "@example.test", Role: role,
		}); err != nil {
			t.Fatal(err)
		}
	}

	h := handler.New(handler.Options{Queries: st.Queries(), Tx: slowStore{st}})
	var wg sync.WaitGroup
	var errs [2]error
	for i, user := range admins {
		wg.Add(1)
		go func() {
			defer wg.Done()
			caller := fmauth.WithClaims(ctx, &fmauth.Claims{UserID: user, FamilyID: family})
			_, errs[i] = h.LeaveFamily(caller, connect.NewRequest(&familyv1.LeaveFamilyRequest{FamilyId: family}))
		}()
	}
	wg.Wait()

	failed := 0
	for _, err := range errs {
		if err != nil {
			failed++
			if connect.CodeOf(err) != connect.CodeFailedPrecondition {
				t.Fatalf("loser error = %v, want failed_precondition", err)
			}
		}
	}
	if failed != 1 {
		t.Fatalf("rejected leaves = %d, want exactly 1 (%v)", failed, errs)
	}
	left, err := st.Queries().CountAdmins(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if left != 1 {
		t.Fatalf("admins left = %d, want 1", left)
	}
}
