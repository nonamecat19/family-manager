package handler

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/sdk/go/family/v1/familyv1connect"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/family"
)

type membershipFamily struct {
	familyv1connect.UnimplementedFamilyServiceHandler
	resp  *familyv1.GetUserMembershipResponse
	err   error
	calls int
}

func (f *membershipFamily) GetUserMembership(
	_ context.Context, _ *connect.Request[familyv1.GetUserMembershipRequest],
) (*connect.Response[familyv1.GetUserMembershipResponse], error) {
	f.calls++
	if f.err != nil {
		return nil, f.err
	}
	return connect.NewResponse(f.resp), nil
}

func newMembershipHandler(t *testing.T, fam *membershipFamily) (*Handler, *fakeStore) {
	t.Helper()
	store := newFakeStore()
	seedHousehold(store)
	var client *family.Client
	if fam != nil {
		mux := http.NewServeMux()
		mux.Handle(familyv1connect.NewFamilyServiceHandler(fam))
		srv := httptest.NewServer(mux)
		t.Cleanup(srv.Close)
		client = family.New(srv.URL, srv.URL, 0)
	}
	h := New(Options{
		Queries: store, Tx: store, Family: client,
		Now: func() time.Time { return testNow },
	})
	return h, store
}

func ctxWithGeneration(user string, generation int64) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: user, FamilyID: testFamily, MembershipGeneration: generation,
	})
}

func getSettings(h *Handler, ctx context.Context) error {
	_, err := h.GetFamilySettings(ctx, connect.NewRequest(&tasksv1.GetFamilySettingsRequest{}))
	return err
}

func setState(s *fakeStore, user string, revision, generation int64, active bool) {
	s.membershipStates[testFamily+"|"+user] = db.MembershipState{
		FamilyID: pgconv.MustUUID(testFamily), UserID: pgconv.MustUUID(user),
		Revision: revision, Generation: generation, Active: active,
	}
}

func stateOf(s *fakeStore, user string) db.MembershipState {
	return s.membershipStates[testFamily+"|"+user]
}

func TestNewerTokenGenerationCatchesUpFromFamily(t *testing.T) {
	fam := &membershipFamily{resp: &familyv1.GetUserMembershipResponse{
		InFamily: true, FamilyId: testFamily, MembershipGeneration: 3,
	}}
	h, store := newMembershipHandler(t, fam)

	if err := getSettings(h, ctxWithGeneration(sergiy, 3)); err != nil {
		t.Fatalf("GetFamilySettings: %v", err)
	}
	st := stateOf(store, sergiy)
	if !st.Active || st.Generation != 3 || st.Revision != 0 {
		t.Errorf("membership state = %+v, want active generation 3 revision 0", st)
	}
	if fam.calls != 1 {
		t.Errorf("family calls = %d, want 1", fam.calls)
	}

	if err := getSettings(h, ctxWithGeneration(sergiy, 3)); err != nil {
		t.Fatalf("second GetFamilySettings: %v", err)
	}
	if fam.calls != 1 {
		t.Errorf("family calls after catch-up = %d, want 1", fam.calls)
	}
}

func TestCatchUpRejectsWhatFamilyDoesNotConfirm(t *testing.T) {
	cases := map[string]*membershipFamily{
		"not in family":      {resp: &familyv1.GetUserMembershipResponse{InFamily: false}},
		"other family":       {resp: &familyv1.GetUserMembershipResponse{InFamily: true, FamilyId: otherFam, MembershipGeneration: 3}},
		"newer generation":   {resp: &familyv1.GetUserMembershipResponse{InFamily: true, FamilyId: testFamily, MembershipGeneration: 5}},
		"older generation":   {resp: &familyv1.GetUserMembershipResponse{InFamily: true, FamilyId: testFamily, MembershipGeneration: 2}},
		"family unavailable": {err: connect.NewError(connect.CodeUnavailable, errors.New("family down"))},
	}
	for name, fam := range cases {
		t.Run(name, func(t *testing.T) {
			h, store := newMembershipHandler(t, fam)
			err := getSettings(h, ctxWithGeneration(sergiy, 3))
			if got := codeOf(t, err); got != connect.CodeFailedPrecondition {
				t.Errorf("code = %v, want FailedPrecondition", got)
			}
			if st := stateOf(store, sergiy); st.Generation != 0 || st.Revision != 0 {
				t.Errorf("membership state changed to %+v", st)
			}
		})
	}
}

func TestOlderOrInactiveTokenIsRejectedWithoutAskingFamily(t *testing.T) {
	cases := []struct {
		name                 string
		revision, generation int64
		active               bool
		token                int64
	}{
		{"older than stored", 4, 4, true, 3},
		{"same generation but removed", 4, 3, false, 3},
		{"older than removal", 4, 3, false, 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fam := &membershipFamily{resp: &familyv1.GetUserMembershipResponse{
				InFamily: true, FamilyId: testFamily, MembershipGeneration: tc.token,
			}}
			h, store := newMembershipHandler(t, fam)
			setState(store, sergiy, tc.revision, tc.generation, tc.active)

			err := getSettings(h, ctxWithGeneration(sergiy, tc.token))
			if got := codeOf(t, err); got != connect.CodeFailedPrecondition {
				t.Errorf("code = %v, want FailedPrecondition", got)
			}
			if fam.calls != 0 {
				t.Errorf("family calls = %d, want 0", fam.calls)
			}
			if st := stateOf(store, sergiy); st.Generation != tc.generation || st.Active != tc.active {
				t.Errorf("membership state changed to %+v", st)
			}
		})
	}
}

func TestCatchUpDoesNotOverrideNewerRemoval(t *testing.T) {
	fam := &membershipFamily{resp: &familyv1.GetUserMembershipResponse{
		InFamily: true, FamilyId: testFamily, MembershipGeneration: 5,
	}}
	h, store := newMembershipHandler(t, fam)
	setState(store, sergiy, 6, 4, false)

	err := getSettings(h, ctxWithGeneration(sergiy, 5))
	if got := codeOf(t, err); got != connect.CodeFailedPrecondition {
		t.Errorf("code = %v, want FailedPrecondition", got)
	}
	if st := stateOf(store, sergiy); st.Active || st.Revision != 6 || st.Generation != 4 {
		t.Errorf("membership state = %+v, want the newer removal kept", st)
	}
}

func TestCatchUpKeepsRevisionSoPendingRemovalStillApplies(t *testing.T) {
	fam := &membershipFamily{resp: &familyv1.GetUserMembershipResponse{
		InFamily: true, FamilyId: testFamily, MembershipGeneration: 3,
	}}
	h, store := newMembershipHandler(t, fam)
	setState(store, sergiy, 2, 2, true)

	if err := getSettings(h, ctxWithGeneration(sergiy, 3)); err != nil {
		t.Fatalf("GetFamilySettings: %v", err)
	}
	st := stateOf(store, sergiy)
	if !st.Active || st.Generation != 3 {
		t.Fatalf("membership state = %+v, want active generation 3", st)
	}
	const pendingRemovalRevision = 3
	if st.Revision >= pendingRemovalRevision {
		t.Errorf("revision = %d, a pending removal at revision %d would be skipped", st.Revision, pendingRemovalRevision)
	}
}

func TestStaleTokenWithoutFamilyClientIsFailedPrecondition(t *testing.T) {
	h, _ := newMembershipHandler(t, nil)
	err := getSettings(h, ctxWithGeneration(sergiy, 2))
	if got := codeOf(t, err); got != connect.CodeFailedPrecondition {
		t.Errorf("code = %v, want FailedPrecondition", got)
	}
}

type generationMembersFamily struct {
	familyv1connect.UnimplementedFamilyServiceHandler
}

func (generationMembersFamily) ListMembers(
	context.Context, *connect.Request[familyv1.ListMembersRequest],
) (*connect.Response[familyv1.ListMembersResponse], error) {
	return connect.NewResponse(&familyv1.ListMembersResponse{Members: []*familyv1.Member{
		{UserId: sergiy, DisplayName: "Сергій"},
		{UserId: newbie, DisplayName: "Новенька", MembershipGeneration: 7},
	}}), nil
}

func TestBirthdayMemberRefreshCatchesUpNewMemberGeneration(t *testing.T) {
	mux := http.NewServeMux()
	mux.Handle(familyv1connect.NewFamilyServiceHandler(generationMembersFamily{}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	h, store := newBirthdayHandler(t, family.New(srv.URL, srv.URL, 0))

	req := connect.NewRequest(&tasksv1.CreateBirthdayRequest{Name: "x", Day: 15, Month: 9})
	req.Header().Set("Authorization", "Bearer caller-token")
	if _, err := h.CreateBirthday(ctxOf(sergiy), req); err != nil {
		t.Fatalf("CreateBirthday: %v", err)
	}
	if st := stateOf(store.fakeStore, newbie); !st.Active || st.Generation != 7 || st.Revision != 0 {
		t.Errorf("newbie membership state = %+v, want active generation 7", st)
	}
	if _, ok := store.members[testFamily+"|"+newbie]; !ok {
		t.Error("newbie is not a known member")
	}
}
