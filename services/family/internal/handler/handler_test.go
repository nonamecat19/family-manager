package handler

import (
	"context"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

var fixedNow = time.Date(2026, 3, 12, 10, 0, 0, 0, time.UTC)

type fixture struct {
	h     *Handler
	store *fakeStore
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	store := newFakeStore()
	h := New(Options{
		Queries:       store,
		Tx:            store,
		InvitationTTL: 48 * time.Hour,
		Now:           func() time.Time { return fixedNow },
	})
	return &fixture{h: h, store: store}
}

func asUser(userID string) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: userID,
		Email:  userID + "@example.test",
	})
}

const (
	alice = "11111111-1111-4111-8111-111111111111"
	bob   = "22222222-2222-4222-8222-222222222222"
	carol = "33333333-3333-4333-8333-333333333333"
)

func (f *fixture) createFamilyAs(t *testing.T, userID, name string) *familyv1.Family {
	t.Helper()
	res, err := f.h.CreateFamily(asUser(userID), connect.NewRequest(&familyv1.CreateFamilyRequest{
		Name: name,
	}))
	if err != nil {
		t.Fatalf("CreateFamily: %v", err)
	}
	return res.Msg.GetFamily()
}

func TestCreateFamilyMakesTheCreatorAnAdmin(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Test Household")

	if fam.GetName() != "Test Household" {
		t.Errorf("name = %q", fam.GetName())
	}
	if fam.GetOwnerUserId() != alice {
		t.Errorf("owner = %q, want alice", fam.GetOwnerUserId())
	}

	members, err := f.h.ListMembers(asUser(alice), connect.NewRequest(&familyv1.ListMembersRequest{}))
	if err != nil {
		t.Fatalf("ListMembers: %v", err)
	}
	if len(members.Msg.GetMembers()) != 1 {
		t.Fatalf("got %d members, want 1", len(members.Msg.GetMembers()))
	}
	if got := members.Msg.GetMembers()[0].GetRole(); got != familyv1.Role_ROLE_ADMIN {
		t.Errorf("creator role = %v, want admin", got)
	}
	if !f.store.sawSubject(events.SubjectFamilyMemberJoined) {
		t.Error("expected family.member.joined")
	}
}

func TestCreateFamilyRequiresAuthentication(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.CreateFamily(context.Background(),
		connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "x"}))
	if connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("code = %v, want unauthenticated", connect.CodeOf(err))
	}
}

func TestCreateFamilyRejectsBlankName(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.CreateFamily(asUser(alice),
		connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "   "}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument", connect.CodeOf(err))
	}
}

func TestCreateSecondFamilyIsRejected(t *testing.T) {
	f := newFixture(t)
	f.createFamilyAs(t, alice, "First")

	_, err := f.h.CreateFamily(asUser(alice),
		connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Second"}))
	if connect.CodeOf(err) != connect.CodeAlreadyExists {
		t.Fatalf("code = %v, want already_exists", connect.CodeOf(err))
	}
}

func TestGetFamilyRejectsAnotherFamilysID(t *testing.T) {
	f := newFixture(t)
	f.createFamilyAs(t, alice, "Alice household")
	other := f.createFamilyAs(t, bob, "Bob household")

	_, err := f.h.GetFamily(asUser(alice),
		connect.NewRequest(&familyv1.GetFamilyRequest{FamilyId: other.GetId()}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("code = %v, want permission_denied", connect.CodeOf(err))
	}
}

func TestGetFamilyWithoutMembershipFails(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.GetFamily(asUser(alice), connect.NewRequest(&familyv1.GetFamilyRequest{}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}
}

func TestInviteRequiresAdmin(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	inv := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, inv)

	_, err := f.h.InviteMember(asUser(bob), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: fam.GetId(), Email: "carol@example.test",
	}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("code = %v, want permission_denied", connect.CodeOf(err))
	}
}

func TestInviteReturnsTokenOnceAndStoresOnlyItsHash(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	res, err := f.h.InviteMember(asUser(alice), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: fam.GetId(), Email: "bob@example.test",
	}))
	if err != nil {
		t.Fatalf("InviteMember: %v", err)
	}

	token := res.Msg.GetToken()
	if token == "" {
		t.Fatal("expected a plaintext token in the response")
	}

	for _, stored := range f.store.invitations {
		if stored.TokenHash == token {
			t.Error("the plaintext token was stored; only its hash may be")
		}
		if stored.TokenHash != hashToken(token) {
			t.Error("stored hash does not match the issued token")
		}
	}
	if !f.store.sawSubject(events.SubjectFamilyMemberInvited) {
		t.Error("expected family.member.invited")
	}
}

func TestInviteDefaultsToMemberRole(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	inv := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, inv)

	members, err := f.h.ListMembers(asUser(alice), connect.NewRequest(&familyv1.ListMembersRequest{}))
	if err != nil {
		t.Fatalf("ListMembers: %v", err)
	}
	for _, m := range members.Msg.GetMembers() {
		if m.GetUserId() == bob && m.GetRole() != familyv1.Role_ROLE_MEMBER {
			t.Errorf("bob's role = %v, want member", m.GetRole())
		}
	}
}

func TestAcceptExpiredInvitationFails(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	token := f.invite(t, alice, fam.GetId(), "bob@example.test")

	f.h.now = func() time.Time { return fixedNow.Add(72 * time.Hour) }

	_, err := f.h.AcceptInvitation(asUser(bob),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: token}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}
}

func TestAcceptUnknownTokenIsNotFound(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.AcceptInvitation(asUser(bob),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: "nonsense"}))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("code = %v, want not_found", connect.CodeOf(err))
	}
}

func TestAcceptTwiceFails(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	token := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, token)

	_, err := f.h.AcceptInvitation(asUser(carol),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: token}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}
}

func TestRevokedInvitationCannotBeAccepted(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	res, err := f.h.InviteMember(asUser(alice), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: fam.GetId(), Email: "bob@example.test",
	}))
	if err != nil {
		t.Fatalf("InviteMember: %v", err)
	}

	if _, err := f.h.RevokeInvitation(asUser(alice),
		connect.NewRequest(&familyv1.RevokeInvitationRequest{
			InvitationId: res.Msg.GetInvitation().GetId(),
		})); err != nil {
		t.Fatalf("RevokeInvitation: %v", err)
	}

	_, err = f.h.AcceptInvitation(asUser(bob),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: res.Msg.GetToken()}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}
}

func TestRemoveMemberRefusesSelf(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	_, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: alice,
	}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument", connect.CodeOf(err))
	}
}

func TestRemoveMemberPublishesAndDeletes(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))

	if _, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: bob,
	})); err != nil {
		t.Fatalf("RemoveMember: %v", err)
	}

	members, err := f.h.ListMembers(asUser(alice), connect.NewRequest(&familyv1.ListMembersRequest{}))
	if err != nil {
		t.Fatalf("ListMembers: %v", err)
	}
	if len(members.Msg.GetMembers()) != 1 {
		t.Errorf("got %d members after removal, want 1", len(members.Msg.GetMembers()))
	}
	if !f.store.sawSubject(events.SubjectFamilyMemberRemoved) {
		t.Error("expected family.member.removed")
	}
}

func TestMembershipOutboxRevisionsIncreasePerUser(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	token := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, token)
	if _, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: bob,
	})); err != nil {
		t.Fatalf("RemoveMember: %v", err)
	}

	var bobRevisions []int64
	var bobGenerations []int64
	for _, row := range f.store.outbox {
		if row.Subject == string(events.SubjectFamilyMemberJoined) {
			var event familyv1.MemberJoinedEvent
			if err := proto.Unmarshal(row.Payload, &event); err != nil {
				t.Fatal(err)
			}
			if event.GetUserId() == bob {
				bobRevisions = append(bobRevisions, event.GetRevision())
				bobGenerations = append(bobGenerations, event.GetMembershipGeneration())
			}
		}
		if row.Subject == string(events.SubjectFamilyMemberRemoved) {
			var event familyv1.MemberRemovedEvent
			if err := proto.Unmarshal(row.Payload, &event); err != nil {
				t.Fatal(err)
			}
			if event.GetUserId() == bob {
				bobRevisions = append(bobRevisions, event.GetRevision())
				bobGenerations = append(bobGenerations, event.GetMembershipGeneration())
			}
		}
		if row.Subject == string(events.SubjectFamilyMemberInvited) && (row.MemberUserID.Valid || row.Revision != nil) {
			t.Fatal("invitation event unexpectedly has a member revision")
		}
	}
	if len(bobRevisions) != 2 || bobRevisions[0] != 1 || bobRevisions[1] != 2 {
		t.Fatalf("bob membership revisions = %v, want [1 2]", bobRevisions)
	}
	if len(bobGenerations) != 2 || bobGenerations[0] != 1 || bobGenerations[1] != 1 {
		t.Fatalf("bob membership generations = %v, want [1 1]", bobGenerations)
	}
}

func TestMembershipGenerationAdvancesAfterRejoin(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	firstInvite := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, firstInvite)
	if _, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: bob,
	})); err != nil {
		t.Fatalf("RemoveMember: %v", err)
	}
	secondInvite := f.invite(t, alice, fam.GetId(), "bob@example.test")
	f.accept(t, bob, secondInvite)

	res, err := f.h.GetUserMembership(context.Background(),
		connect.NewRequest(&familyv1.GetUserMembershipRequest{UserId: bob}))
	if err != nil {
		t.Fatalf("GetUserMembership: %v", err)
	}
	if got := res.Msg.GetMembershipGeneration(); got != 3 {
		t.Fatalf("membership generation = %d, want 3", got)
	}

	var generations []int64
	for _, row := range f.store.outbox {
		if row.Subject == string(events.SubjectFamilyMemberJoined) {
			var event familyv1.MemberJoinedEvent
			if err := proto.Unmarshal(row.Payload, &event); err != nil {
				t.Fatal(err)
			}
			if event.GetUserId() == bob {
				generations = append(generations, event.GetMembershipGeneration())
			}
		}
		if row.Subject == string(events.SubjectFamilyMemberRemoved) {
			var event familyv1.MemberRemovedEvent
			if err := proto.Unmarshal(row.Payload, &event); err != nil {
				t.Fatal(err)
			}
			if event.GetUserId() == bob {
				generations = append(generations, event.GetMembershipGeneration())
			}
		}
	}
	if len(generations) != 3 || generations[0] != 1 || generations[1] != 1 || generations[2] != 3 {
		t.Fatalf("membership generations = %v, want [1 1 3]", generations)
	}
}

func TestLastAdminCannotLeave(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))

	_, err := f.h.LeaveFamily(asUser(alice),
		connect.NewRequest(&familyv1.LeaveFamilyRequest{FamilyId: fam.GetId()}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}

	if _, err := f.h.LeaveFamily(asUser(bob),
		connect.NewRequest(&familyv1.LeaveFamilyRequest{FamilyId: fam.GetId()})); err != nil {
		t.Fatalf("member LeaveFamily: %v", err)
	}
}

func TestCheckMembershipAnswersForSiblingServices(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	res, err := f.h.CheckMembership(context.Background(),
		connect.NewRequest(&familyv1.CheckMembershipRequest{UserId: alice, FamilyId: fam.GetId()}))
	if err != nil {
		t.Fatalf("CheckMembership: %v", err)
	}
	if !res.Msg.GetIsMember() || res.Msg.GetRole() != familyv1.Role_ROLE_ADMIN {
		t.Errorf("got is_member=%v role=%v, want true/admin", res.Msg.GetIsMember(), res.Msg.GetRole())
	}

	res, err = f.h.CheckMembership(context.Background(),
		connect.NewRequest(&familyv1.CheckMembershipRequest{UserId: carol, FamilyId: fam.GetId()}))
	if err != nil {
		t.Fatalf("CheckMembership(non-member): %v", err)
	}
	if res.Msg.GetIsMember() {
		t.Error("carol is not a member but CheckMembership said she is")
	}
}

func TestCheckMembershipValidatesIDs(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.CheckMembership(context.Background(),
		connect.NewRequest(&familyv1.CheckMembershipRequest{UserId: "", FamilyId: ""}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument", connect.CodeOf(err))
	}
}

func TestOutboxFailureRollsBackTheWrite(t *testing.T) {
	f := newFixture(t)
	f.store.failOn["InsertFamilyOutboxEvent"] = errBoom

	_, err := f.h.CreateFamily(asUser(alice), connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Household"}))
	if connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("code = %v, want internal", connect.CodeOf(err))
	}
	if len(f.store.families) != 0 || len(f.store.members) != 0 || len(f.store.outbox) != 0 {
		t.Fatalf("transaction was partially committed: families=%d members=%d outbox=%d",
			len(f.store.families), len(f.store.members), len(f.store.outbox))
	}
}

func TestStoreFailureBecomesInternal(t *testing.T) {
	f := newFixture(t)
	f.store.failOn["CreateFamily"] = errBoom

	_, err := f.h.CreateFamily(asUser(alice),
		connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Household"}))
	if connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("code = %v, want internal", connect.CodeOf(err))
	}
	if strings.Contains(err.Error(), errBoom.Error()) {
		t.Fatalf("wire message leaked the cause: %q", err.Error())
	}
}

func (f *fixture) invite(t *testing.T, adminID, familyID, email string) string {
	t.Helper()
	res, err := f.h.InviteMember(asUser(adminID), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: familyID, Email: email,
	}))
	if err != nil {
		t.Fatalf("InviteMember: %v", err)
	}
	return res.Msg.GetToken()
}

func (f *fixture) accept(t *testing.T, userID, token string) {
	t.Helper()
	if _, err := f.h.AcceptInvitation(asUser(userID),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: token})); err != nil {
		t.Fatalf("AcceptInvitation: %v", err)
	}
}

func TestGetUserMembershipAnswersForAuth(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")

	res, err := f.h.GetUserMembership(context.Background(),
		connect.NewRequest(&familyv1.GetUserMembershipRequest{UserId: alice}))
	if err != nil {
		t.Fatalf("GetUserMembership: %v", err)
	}
	if !res.Msg.GetInFamily() {
		t.Fatal("alice is in a family but GetUserMembership said otherwise")
	}
	if res.Msg.GetFamilyId() != fam.GetId() {
		t.Errorf("family_id = %q, want %q", res.Msg.GetFamilyId(), fam.GetId())
	}
	if res.Msg.GetRole() != familyv1.Role_ROLE_ADMIN {
		t.Errorf("role = %v, want admin", res.Msg.GetRole())
	}
	if res.Msg.GetMembershipGeneration() != 1 {
		t.Errorf("membership generation = %d, want 1", res.Msg.GetMembershipGeneration())
	}
}

func TestGetUserMembershipTreatsNoFamilyAsNormal(t *testing.T) {
	f := newFixture(t)

	res, err := f.h.GetUserMembership(context.Background(),
		connect.NewRequest(&familyv1.GetUserMembershipRequest{UserId: carol}))
	if err != nil {
		t.Fatalf("GetUserMembership: %v", err)
	}
	if res.Msg.GetInFamily() || res.Msg.GetFamilyId() != "" {
		t.Errorf("expected in_family=false with no id, got %v/%q",
			res.Msg.GetInFamily(), res.Msg.GetFamilyId())
	}
}

func TestGetUserMembershipValidatesTheUserID(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.GetUserMembership(context.Background(),
		connect.NewRequest(&familyv1.GetUserMembershipRequest{UserId: "not-a-uuid"}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument", connect.CodeOf(err))
	}
}

func TestInviteMemberNormalizesTheAddress(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Test Household")

	res, err := f.h.InviteMember(asUser(alice), connect.NewRequest(&familyv1.InviteMemberRequest{
		FamilyId: fam.GetId(), Email: "  Ada.Lovelace@Example.TEST ",
	}))
	if err != nil {
		t.Fatalf("InviteMember: %v", err)
	}
	if got := res.Msg.GetInvitation().GetEmail(); got != "ada.lovelace@example.test" {
		t.Fatalf("stored email = %q, want it normalized", got)
	}
}

func TestInviteMemberRejectsAMalformedAddress(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Test Household")

	for _, email := range []string{"", "  ", "ada", "ada@", "@example.test", "ada@example"} {
		_, err := f.h.InviteMember(asUser(alice), connect.NewRequest(&familyv1.InviteMemberRequest{
			FamilyId: fam.GetId(), Email: email,
		}))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("InviteMember(%q) code = %v, want invalid_argument", email, connect.CodeOf(err))
		}
	}
}

func TestCreateFamilyRejectsAnOversizeName(t *testing.T) {
	f := newFixture(t)
	_, err := f.h.CreateFamily(asUser(alice), connect.NewRequest(&familyv1.CreateFamilyRequest{
		Name: strings.Repeat("x", maxNameRunes+1),
	}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument (err=%v)", connect.CodeOf(err), err)
	}
}

func TestCreateFamilyAcceptsAMaxLengthCyrillicName(t *testing.T) {
	f := newFixture(t)
	if _, err := f.h.CreateFamily(asUser(alice), connect.NewRequest(&familyv1.CreateFamilyRequest{
		Name: strings.Repeat("д", maxNameRunes),
	})); err != nil {
		t.Fatalf("CreateFamily: %v", err)
	}
}

func TestCreateFamilyLeavesNoEmptyHouseholdWhenAddingTheOwnerFails(t *testing.T) {
	f := newFixture(t)
	f.store.failOn["AddMember"] = errBoom

	if _, err := f.h.CreateFamily(asUser(alice),
		connect.NewRequest(&familyv1.CreateFamilyRequest{Name: "Test Household"})); err == nil {
		t.Fatal("CreateFamily succeeded despite a failing AddMember")
	}
	if n := len(f.store.families); n != 0 {
		t.Fatalf("%d family row(s) left behind, want 0", n)
	}
}

func TestAcceptInvitationLeavesNoMemberWhenTheInvitationCannotBeSpent(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Test Household")
	token := f.invite(t, alice, fam.GetId(), "bob@example.test")

	f.store.failOn["MarkInvitationAccepted"] = errBoom
	if _, err := f.h.AcceptInvitation(asUser(bob),
		connect.NewRequest(&familyv1.AcceptInvitationRequest{Token: token})); err == nil {
		t.Fatal("AcceptInvitation succeeded despite a failing MarkInvitationAccepted")
	}
	delete(f.store.failOn, "MarkInvitationAccepted")

	if n := len(f.store.members); n != 1 {
		t.Fatalf("%d member(s) after a failed accept, want 1", n)
	}
}

func (f *fixture) makeAdmin(t *testing.T, familyID, userID string) {
	t.Helper()
	fid, uid := pgconv.MustUUID(familyID), pgconv.MustUUID(userID)
	key := memberKey(fid, uid)
	m := f.store.members[key]
	m.Role = roleAdmin
	f.store.members[key] = m
}

func TestLeaveFamilyRechecksLastAdminInsideTheLockedTransaction(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))
	f.makeAdmin(t, fam.GetId(), bob)

	f.store.onTx = func() {
		delete(f.store.members, memberKey(pgconv.MustUUID(fam.GetId()), pgconv.MustUUID(bob)))
	}
	_, err := f.h.LeaveFamily(asUser(alice),
		connect.NewRequest(&familyv1.LeaveFamilyRequest{FamilyId: fam.GetId()}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("code = %v, want failed_precondition", connect.CodeOf(err))
	}
	if f.store.locks == 0 {
		t.Error("family row was not locked")
	}
	if _, ok := f.store.members[memberKey(pgconv.MustUUID(fam.GetId()), pgconv.MustUUID(alice))]; !ok {
		t.Error("last admin was removed")
	}
}

func TestRemoveMemberCannotRemoveTheLastAdmin(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))
	f.makeAdmin(t, fam.GetId(), bob)

	f.store.onTx = func() {
		delete(f.store.members, memberKey(pgconv.MustUUID(fam.GetId()), pgconv.MustUUID(alice)))
	}
	_, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: bob,
	}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("code = %v, want permission_denied", connect.CodeOf(err))
	}
	if _, ok := f.store.members[memberKey(pgconv.MustUUID(fam.GetId()), pgconv.MustUUID(bob))]; !ok {
		t.Error("remaining admin was removed by a stale requester")
	}
}

func TestRemoveMemberRejectsARequesterDemotedBeforeTheLock(t *testing.T) {
	f := newFixture(t)
	fam := f.createFamilyAs(t, alice, "Household")
	f.accept(t, bob, f.invite(t, alice, fam.GetId(), "bob@example.test"))
	f.makeAdmin(t, fam.GetId(), bob)

	f.store.onTx = func() {
		k := memberKey(pgconv.MustUUID(fam.GetId()), pgconv.MustUUID(alice))
		m := f.store.members[k]
		m.Role = "member"
		f.store.members[k] = m
	}
	_, err := f.h.RemoveMember(asUser(alice), connect.NewRequest(&familyv1.RemoveMemberRequest{
		FamilyId: fam.GetId(), UserId: bob,
	}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("code = %v, want permission_denied", connect.CodeOf(err))
	}
}
