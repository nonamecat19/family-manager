package handler_test

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	dbfs "github.com/nnc/family-manager/services/finance/internal/db"
	"github.com/nnc/family-manager/services/finance/internal/handler"
	"github.com/nnc/family-manager/services/finance/internal/projection"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

func memberRacePool(t *testing.T) *pgxpool.Pool {
	t.Helper()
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
	return pool
}

func freshMember(t *testing.T, pool *pgxpool.Pool) (string, string) {
	t.Helper()
	var family, user string
	if err := pool.QueryRow(context.Background(),
		"SELECT gen_random_uuid()::text, gen_random_uuid()::text").Scan(&family, &user); err != nil {
		t.Fatal(err)
	}
	return family, user
}

func memberRows(t *testing.T, pool *pgxpool.Pool, family, user string) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(),
		"SELECT COUNT(*) FROM finance_members WHERE family_id = $1 AND user_id = $2", family, user).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func tokenOf(family, user string, generation int64) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: user, FamilyID: family, MembershipGeneration: generation, Email: "olena@example.test",
	})
}

func TestRemovalCommittingDuringTheSelfInsertKeepsTheMemberOutAgainstPostgres(t *testing.T) {
	pool := memberRacePool(t)
	ctx := context.Background()
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	family, user := freshMember(t, pool)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := db.New(pool).WithTx(tx)
	params := db.LockMemberParams{FamilyID: pgconv.MustUUID(family), UserID: pgconv.MustUUID(user)}
	if err := q.LockMember(ctx, params); err != nil {
		t.Fatal(err)
	}
	if _, err := q.ApplyMemberRemoved(ctx, db.ApplyMemberRemovedParams{
		FamilyID: params.FamilyID, UserID: params.UserID, Revision: 4,
	}); err != nil {
		t.Fatal(err)
	}

	done := make(chan error, 1)
	go func() {
		_, err := h.ListMembers(tokenOf(family, user, 3), connect.NewRequest(&financev1.ListMembersRequest{}))
		done <- err
	}()
	select {
	case err := <-done:
		t.Fatalf("the self insert did not wait for the removal in flight: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	select {
	case err := <-done:
		if reason, _, _ := rpc.ReasonOf(err); connect.CodeOf(err) != connect.CodeFailedPrecondition ||
			reason != rpc.ReasonMembershipStale {
			t.Fatalf("err = %v, want failed_precondition membership_stale", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the request never finished")
	}
	if n := memberRows(t, pool, family, user); n != 0 {
		t.Fatalf("finance_members has %d row(s) for the removed member, want 0", n)
	}
}

func TestRemovedMemberNeverComesBackUnderConcurrentRemovalAgainstPostgres(t *testing.T) {
	pool := memberRacePool(t)
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	members := projection.NewMembers(st, nil)

	for range 100 {
		family, user := freshMember(t, pool)
		payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: 4})
		if err != nil {
			t.Fatal(err)
		}
		start := make(chan struct{})
		var wg sync.WaitGroup
		var removeErr error
		wg.Go(func() {
			<-start
			_, _ = h.ListMembers(tokenOf(family, user, 3), connect.NewRequest(&financev1.ListMembersRequest{}))
		})
		wg.Go(func() {
			<-start
			removeErr = members.Handle(context.Background(), events.SubjectFamilyMemberRemoved, payload)
		})
		close(start)
		wg.Wait()
		if removeErr != nil {
			t.Fatal(removeErr)
		}
		if n := memberRows(t, pool, family, user); n != 0 {
			t.Fatalf("a removed member came back: %d row(s) after the removal applied", n)
		}
	}
}
