package handler

import (
	"strings"
	"testing"
	"time"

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

func TestInvitationRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	accept := func(token string) error {
		_, err := f.h.AcceptInvitation(asUser(carol),
			connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: token}))
		return err
	}

	_, err := f.h.InviteMember(asUser(alice), connect.NewRequest(&familyv1.InviteMemberRequest{Email: "nobody"}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonInvalidEmail)

	wantReason(t, accept(" "), connect.CodeInvalidArgument, rpc.ReasonInvitationTokenRequired)
	wantReason(t, accept("nonsense"), connect.CodeNotFound, "invitation_not_found")

	used := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, used)
	wantReason(t, accept(used), connect.CodeFailedPrecondition, rpc.ReasonInvitationNotPending)

	stale := f.invite(t, alice, fam.GetId(), "carol@example.test")
	f.h.now = func() time.Time { return fixedNow.Add(72 * time.Hour) }
	wantReason(t, accept(stale), connect.CodeFailedPrecondition, rpc.ReasonInvitationExpired)
}

func TestInputRefusalsCarryReasons(t *testing.T) {
	f := newFixture(t)
	create := func(name string) error {
		_, err := f.h.CreateFamily(asUser(alice), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: name}))
		return err
	}
	update := func(req *familyv1.UpdateMySettingsRequest) error {
		_, err := f.h.UpdateMySettings(asUser(alice), connect.NewRequest(req))
		return err
	}

	wantReason(t, create(" "), connect.CodeInvalidArgument, rpc.ReasonNameRequired)
	wantReason(t, create(strings.Repeat("я", maxNameRunes+1)), connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
	wantReason(t, update(&familyv1.UpdateMySettingsRequest{Locale: "de"}),
		connect.CodeInvalidArgument, rpc.ReasonUnsupportedLocale)
	wantReason(t, update(&familyv1.UpdateMySettingsRequest{Timezone: strings.Repeat("x", maxTimezoneSize+1)}),
		connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
}
