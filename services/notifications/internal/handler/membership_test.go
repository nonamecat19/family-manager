package handler

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	notificationsv1 "github.com/nnc/family-manager/sdk/go/notifications/v1"
	"github.com/nnc/family-manager/services/notifications/db"
	"github.com/nnc/family-manager/services/notifications/internal/dbtest"
)

func bobWithGeneration(generation int64) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: bob, FamilyID: family, MembershipGeneration: generation,
	})
}

func recordBob(store *dbtest.Fake, revision int64, removed bool) {
	store.Revisions[family+":"+bob] = dbtest.UserFamilyRevision{Revision: revision, Removed: removed}
}

func TestRemovedMemberTokenCannotBindADeviceToTheFamily(t *testing.T) {
	h, store := newHandler()
	recordBob(store, 4, true)

	_, err := h.RegisterPushToken(bobWithGeneration(3), register(tokenA, notificationsv1.App_APP_NOTES))
	reason, _, _ := rpc.ReasonOf(err)
	if codeOf(err) != connect.CodeFailedPrecondition || reason != rpc.ReasonMembershipStale {
		t.Fatalf("err = %v with reason %q, want failed_precondition membership_stale", err, reason)
	}
	if _, ok := store.Tokens[tokenA]; ok {
		t.Fatal("a removed member's old token bound a device to the family")
	}
}

func TestRejoinedMemberTokenRegisters(t *testing.T) {
	h, store := newHandler()
	recordBob(store, 4, true)

	if _, err := h.RegisterPushToken(bobWithGeneration(5), register(tokenA, notificationsv1.App_APP_NOTES)); err != nil {
		t.Fatalf("a token minted after rejoining was refused: %v", err)
	}
	if got := store.Tokens[tokenA]; !got.FamilyID.Valid {
		t.Fatal("the rejoined member's device is not bound to the family")
	}
}

func TestMemberWithoutRevisionOrWithALaterJoinRegisters(t *testing.T) {
	h, store := newHandler()
	if _, err := h.RegisterPushToken(bobWithGeneration(0), register(tokenA, notificationsv1.App_APP_NOTES)); err != nil {
		t.Fatalf("a member the projection has not seen yet was refused: %v", err)
	}
	recordBob(store, 7, false)
	if _, err := h.RegisterPushToken(bobWithGeneration(2), register(tokenA, notificationsv1.App_APP_NOTES)); err != nil {
		t.Fatalf("a member whose latest change is a join was refused: %v", err)
	}
}

func TestRemovedMemberKeepsUserScopedCalls(t *testing.T) {
	h, store := newHandler()
	recordBob(store, 4, true)

	if _, err := h.GetPreferences(bobWithGeneration(3), connect.NewRequest(&notificationsv1.GetPreferencesRequest{})); err != nil {
		t.Fatalf("preferences belong to the user, not the family: %v", err)
	}
	if _, err := h.UnregisterPushToken(bobWithGeneration(3), connect.NewRequest(&notificationsv1.UnregisterPushTokenRequest{
		Token: tokenA,
	})); err != nil {
		t.Fatalf("a removed member must still be able to unregister their device: %v", err)
	}
}

func TestRevisionLookupFailureIsInternal(t *testing.T) {
	h, store := newHandler()
	store.FailOn["GetUserFamilyRevision"] = errors.New("connection lost")

	_, err := h.RegisterPushToken(bobWithGeneration(1), register(tokenA, notificationsv1.App_APP_NOTES))
	if codeOf(err) != connect.CodeInternal {
		t.Fatalf("err = %v, want internal", err)
	}
}

func TestRemovalAppliedAfterTheCheckLeavesTheDeviceUnbound(t *testing.T) {
	store := dbtest.New()
	h := New(Options{Queries: removalAfterCheck{store}})

	if _, err := h.RegisterPushToken(bobWithGeneration(3), register(tokenA, notificationsv1.App_APP_NOTES)); err != nil {
		t.Fatalf("RegisterPushToken: %v", err)
	}
	if got := store.Tokens[tokenA]; got.FamilyID.Valid {
		t.Fatal("a removal applied between the check and the write left the device bound to the family")
	}
}

type removalAfterCheck struct{ *dbtest.Fake }

func (r removalAfterCheck) GetUserFamilyRevision(ctx context.Context, arg db.GetUserFamilyRevisionParams) (db.GetUserFamilyRevisionRow, error) {
	row, err := r.Fake.GetUserFamilyRevision(ctx, arg)
	recordBob(r.Fake, 4, true)
	return row, err
}
