package handler_test

import (
	"context"
	"sync"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	"github.com/nnc/family-manager/services/family/internal/handler"
	"github.com/nnc/family-manager/services/family/internal/store"
)

type removalAfterFirstRead struct {
	db.Querier
	once   *sync.Once
	remove func()
}

func (r removalAfterFirstRead) GetMembership(ctx context.Context, userID pgtype.UUID) (db.FamilyMember, error) {
	m, err := r.Querier.GetMembership(ctx, userID)
	r.once.Do(r.remove)
	return m, err
}

func (r removalAfterFirstRead) GetMembershipWithGeneration(
	ctx context.Context, userID pgtype.UUID,
) (db.GetMembershipWithGenerationRow, error) {
	m, err := r.Querier.GetMembershipWithGeneration(ctx, userID)
	r.once.Do(r.remove)
	return m, err
}

func TestGetUserMembershipRemovalBetweenReadsAgainstPostgres(t *testing.T) {
	pool := racePool(t)
	st := store.New(pool)
	admin := handler.New(handler.Options{Queries: st.Queries(), Tx: st})
	users := newUsers(t, pool, 2)
	owner, member := users[0], users[1]

	created, err := admin.CreateFamily(as(owner), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Snapshot"}))
	if err != nil {
		t.Fatal(err)
	}
	family := created.Msg.GetFamily().GetId()
	invite, err := admin.InviteMember(as(owner), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: family, Email: "member@example.test",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.AcceptInvitation(as(member), connect.NewRequest(&familyv1.AcceptInvitationRequest{
		Token: invite.Msg.GetToken(),
	})); err != nil {
		t.Fatal(err)
	}
	var joinRevision int64
	if err := pool.QueryRow(context.Background(),
		"SELECT revision FROM family_member_event_revisions WHERE user_id = $1", member).Scan(&joinRevision); err != nil {
		t.Fatal(err)
	}

	var removeErr error
	reader := handler.New(handler.Options{
		Queries: removalAfterFirstRead{Querier: st.Queries(), once: &sync.Once{}, remove: func() {
			_, removeErr = admin.RemoveMember(as(owner), connect.NewRequest(&familyv1.RemoveMemberRequest{
				FamilyId: family, UserId: member,
			}))
		}},
		Tx: st,
	})

	res, err := reader.GetUserMembership(context.Background(),
		connect.NewRequest(&familyv1.GetUserMembershipRequest{UserId: member}))
	if err != nil {
		t.Fatal(err)
	}
	if removeErr != nil {
		t.Fatalf("remove: %v", removeErr)
	}
	var removalRevision int64
	if err := pool.QueryRow(context.Background(),
		"SELECT revision FROM family_member_event_revisions WHERE user_id = $1", member).Scan(&removalRevision); err != nil {
		t.Fatal(err)
	}
	if removalRevision <= joinRevision {
		t.Fatalf("removal revision %d not after join revision %d", removalRevision, joinRevision)
	}

	if !res.Msg.GetInFamily() {
		return
	}
	if res.Msg.GetFamilyId() != family {
		t.Fatalf("family = %q, want %q", res.Msg.GetFamilyId(), family)
	}
	if got := res.Msg.GetMembershipGeneration(); got != joinRevision {
		t.Fatalf("membership in %s reported with generation %d, want the join revision %d (removal is %d)",
			family, got, joinRevision, removalRevision)
	}
}
