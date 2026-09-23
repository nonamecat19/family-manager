package handler

import (
	"context"
	"testing"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

func removeOlena(store *fakeStore, revision int64) {
	family, user := pgconv.MustUUID(testFamily), pgconv.MustUUID(olena)
	delete(store.members, memberKey(family, user))
	store.revisions[memberKey(family, user)] = db.GetMemberRevisionRow{Revision: revision, Removed: true}
}

func olenaWithGeneration(generation int64) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: olena, FamilyID: testFamily, MembershipGeneration: generation, Email: "olena@example.com",
	})
}

func TestRemovedMemberTokenCannotRejoinTheRoster(t *testing.T) {
	h, store, _ := newTestHandler(t)
	removeOlena(store, 4)

	_, err := h.ListMembers(olenaWithGeneration(3), connect.NewRequest(&financev1.ListMembersRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMembershipStale)
	if _, ok := store.members[memberKey(pgconv.MustUUID(testFamily), pgconv.MustUUID(olena))]; ok {
		t.Fatal("a removed member's old token put them back on the household roster")
	}
}

func TestRemovedMemberTokenCannotReadFinance(t *testing.T) {
	h, store, _ := newTestHandler(t)
	shared := seedAccount(store, "Спільна", "cash", "shared", "", 0)
	removeOlena(store, 4)

	_, err := h.GetAccount(olenaWithGeneration(3), connect.NewRequest(&financev1.GetAccountRequest{
		AccountId: pgconv.UUIDString(shared.ID),
	}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMembershipStale)

	_, err = h.GetAccount(olenaWithGeneration(0), connect.NewRequest(&financev1.GetAccountRequest{
		AccountId: pgconv.UUIDString(shared.ID),
	}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMembershipStale)
}

func TestRejoinedMemberTokenIsAccepted(t *testing.T) {
	h, store, _ := newTestHandler(t)
	removeOlena(store, 4)

	if _, err := h.ListMembers(olenaWithGeneration(5), connect.NewRequest(&financev1.ListMembersRequest{})); err != nil {
		t.Fatalf("a token minted after rejoining was refused: %v", err)
	}
}

func TestMemberWithoutRevisionHistoryIsAccepted(t *testing.T) {
	h, _, _ := newTestHandler(t)

	if _, err := h.ListMembers(olenaWithGeneration(0), connect.NewRequest(&financev1.ListMembersRequest{})); err != nil {
		t.Fatalf("a member the projection has not seen yet was refused: %v", err)
	}
}

func TestRemovalLandingAfterTheCallerCheckStillKeepsTheMemberOut(t *testing.T) {
	h, store, _ := newTestHandler(t)
	family, user := pgconv.MustUUID(testFamily), pgconv.MustUUID(olena)
	delete(store.members, memberKey(family, user))
	store.afterRevisionRead = func() {
		store.afterRevisionRead = nil
		removeOlena(store, 4)
	}

	_, err := h.ListMembers(olenaWithGeneration(3), connect.NewRequest(&financev1.ListMembersRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMembershipStale)
	if _, ok := store.members[memberKey(family, user)]; ok {
		t.Fatal("a removal applied between the check and the insert let the member back in")
	}
}
