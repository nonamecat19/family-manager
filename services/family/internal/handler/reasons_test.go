package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) {
	t.Helper()
	got, _, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
}

func TestMembershipRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))

	_, err := f.h.CreateFamily(asUser(alice), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Second"}))
	wantReason(t, err, connect.CodeAlreadyExists, rpc.ReasonAlreadyInFamily)

	_, err = f.h.GetFamily(asUser(carol), connect.NewRequest(&familyv1.GetFamilyRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonNoFamily)

	_, err = f.h.GetFamily(asUser(alice), connect.NewRequest(&familyv1.GetFamilyRequest{FamilyId: carol}))
	wantReason(t, err, connect.CodePermissionDenied, rpc.ReasonWrongFamily)

	_, err = f.h.UpdateFamily(asUser(bob), connect.NewRequest(&familyv1.UpdateFamilyRequest{Name: "Ours"}))
	wantReason(t, err, connect.CodePermissionDenied, rpc.ReasonAdminRequired)

	_, err = f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{UserId: alice}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonCannotRemoveSelf)

	_, err = f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{UserId: carol}))
	wantReason(t, err, connect.CodeNotFound, "member_not_found")

	_, err = f.h.LeaveFamily(asUser(alice), connect.NewRequest(&familyv1.LeaveFamilyRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonLastAdmin)
}
