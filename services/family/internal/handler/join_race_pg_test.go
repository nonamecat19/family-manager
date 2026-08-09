package handler_test

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	dbfs "github.com/nnc/family-manager/services/family/internal/db"
	"github.com/nnc/family-manager/services/family/internal/handler"
	"github.com/nnc/family-manager/services/family/internal/store"
)

func racePool(t *testing.T) *pgxpool.Pool {
	t.Helper()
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
	return pool
}

func newUsers(t *testing.T, pool *pgxpool.Pool, n int) []string {
	t.Helper()
	users := make([]string, n)
	for i := range users {
		if err := pool.QueryRow(context.Background(), "SELECT gen_random_uuid()::text").Scan(&users[i]); err != nil {
			t.Fatal(err)
		}
	}
	return users
}

type slowJoin struct{ db.Querier }

func (s slowJoin) AddMember(ctx context.Context, arg db.AddMemberParams) (db.FamilyMember, error) {
	time.Sleep(100 * time.Millisecond)
	return s.Querier.AddMember(ctx, arg)
}

type slowJoinStore struct{ *store.Pool }

func (s slowJoinStore) InTx(ctx context.Context, fn func(db.Querier) error) error {
	return s.Pool.InTx(ctx, func(q db.Querier) error { return fn(slowJoin{q}) })
}

func as(user string) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: user, Email: user + "@example.test"})
}

func TestConcurrentAcceptOfOneInvitationAgainstPostgres(t *testing.T) {
	pool := racePool(t)
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: slowJoinStore{st}})
	users := newUsers(t, pool, 9)
	admin, joiners := users[0], users[1:]

	created, err := h.CreateFamily(as(admin), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Race"}))
	if err != nil {
		t.Fatal(err)
	}
	family := created.Msg.GetFamily().GetId()
	invite, err := h.InviteMember(as(admin), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: family, Email: "joiner@example.test",
	}))
	if err != nil {
		t.Fatal(err)
	}

	errs := make([]error, len(joiners))
	var wg sync.WaitGroup
	for i, user := range joiners {
		wg.Go(func() {
			_, errs[i] = h.AcceptInvitation(as(user), connect.NewRequest(&familyv1.AcceptInvitationRequest{
				Token: invite.Msg.GetToken(),
			}))
		})
	}
	wg.Wait()

	accepted := 0
	for _, err := range errs {
		if err == nil {
			accepted++
			continue
		}
		reason, _, _ := rpc.ReasonOf(err)
		if connect.CodeOf(err) != connect.CodeFailedPrecondition || reason != rpc.ReasonInvitationNotPending {
			t.Errorf("loser error = %v (reason %q), want failed_precondition %q", err, reason, rpc.ReasonInvitationNotPending)
		}
	}
	if accepted != 1 {
		t.Fatalf("accepted = %d, want exactly 1 (%v)", accepted, errs)
	}
	members, err := h.ListMembers(as(admin), connect.NewRequest(&familyv1.ListMembersRequest{FamilyId: family}))
	if err != nil {
		t.Fatal(err)
	}
	if got := len(members.Msg.GetMembers()); got != 2 {
		t.Fatalf("members = %d, want the admin and one joiner", got)
	}
}

func TestConcurrentCreateFamilyBySameUserAgainstPostgres(t *testing.T) {
	pool := racePool(t)
	st := store.New(pool)
	h := handler.New(handler.Options{Queries: st.Queries(), Tx: slowJoinStore{st}})
	user := newUsers(t, pool, 1)[0]

	errs := make([]error, 8)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() {
			_, errs[i] = h.CreateFamily(as(user), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Twice"}))
		})
	}
	wg.Wait()

	created := 0
	for _, err := range errs {
		if err == nil {
			created++
			continue
		}
		reason, _, _ := rpc.ReasonOf(err)
		if connect.CodeOf(err) != connect.CodeAlreadyExists || reason != rpc.ReasonAlreadyInFamily {
			t.Errorf("loser error = %v (reason %q), want already_exists %q", err, reason, rpc.ReasonAlreadyInFamily)
		}
	}
	if created != 1 {
		t.Fatalf("created = %d, want exactly 1 (%v)", created, errs)
	}
	var families int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM families WHERE owner_user_id = $1", user).Scan(&families); err != nil {
		t.Fatal(err)
	}
	if families != 1 {
		t.Fatalf("families owned = %d, want 1", families)
	}
}
