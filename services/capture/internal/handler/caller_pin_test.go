package handler

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

type pinMembershipStore struct {
	*fakeQuerier
	row   db.LockCaptureMembershipRow
	err   error
	calls int
}

func (s *pinMembershipStore) LockCaptureMembership(context.Context, db.LockCaptureMembershipParams) (db.LockCaptureMembershipRow, error) {
	s.calls++
	return s.row, s.err
}

type pinRefusal struct {
	code    connect.Code
	reason  string
	message string
}

func pinCheckRefusal(t *testing.T, err error, want *pinRefusal) {
	t.Helper()
	if want == nil {
		if err != nil {
			t.Fatalf("error = %v, want the caller accepted", err)
		}
		return
	}
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error = %v, want a connect error", err)
	}
	reason, _, _ := rpc.ReasonOf(err)
	if cerr.Code() != want.code || reason != want.reason || cerr.Message() != want.message {
		t.Fatalf("refusal = %v %q %q, want %v %q %q", cerr.Code(), reason, cerr.Message(), want.code, want.reason, want.message)
	}
}

func TestPinCallerAndMembershipRefusals(t *testing.T) {
	lookupFailed := errors.New("connection reset")
	member := func(generation int64) *fmauth.Claims {
		return &fmauth.Claims{UserID: testMemberAID, FamilyID: testFamilyID, MembershipGeneration: generation}
	}
	noFamily := &pinRefusal{connect.CodePermissionDenied, rpc.ReasonNoFamily, "caller has no family membership"}
	stale := &pinRefusal{connect.CodePermissionDenied, rpc.ReasonMembershipStale, "caller membership is no longer active"}
	cases := []struct {
		name      string
		claims    *fmauth.Claims
		row       db.LockCaptureMembershipRow
		err       error
		want      *pinRefusal
		wantCalls int
	}{
		{"no claims", nil, db.LockCaptureMembershipRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "auth: no verified claims on context"}, 0},
		{"empty subject", &fmauth.Claims{FamilyID: testFamilyID}, db.LockCaptureMembershipRow{}, nil, noFamily, 0},
		{"empty family", &fmauth.Claims{UserID: testMemberAID}, db.LockCaptureMembershipRow{}, nil, noFamily, 0},
		{"non-uuid family", &fmauth.Claims{UserID: testMemberAID, FamilyID: "family-1"}, db.LockCaptureMembershipRow{}, nil,
			&pinRefusal{connect.CodePermissionDenied, "", "caller has an invalid family id"}, 0},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: "family-1"}, db.LockCaptureMembershipRow{}, nil,
			&pinRefusal{connect.CodePermissionDenied, "", "caller has an invalid user id"}, 0},
		{"membership newer than the token", member(4), db.LockCaptureMembershipRow{MembershipGeneration: 5, Active: true}, nil, stale, 1},
		{"membership at the token's generation", member(5), db.LockCaptureMembershipRow{MembershipGeneration: 5, Active: true}, nil, nil, 1},
		{"membership older than the token", member(6), db.LockCaptureMembershipRow{MembershipGeneration: 5, Active: true}, nil, stale, 1},
		{"inactive at the token's generation", member(5), db.LockCaptureMembershipRow{MembershipGeneration: 5}, nil, stale, 1},
		{"no membership row", member(5), db.LockCaptureMembershipRow{}, pgx.ErrNoRows, stale, 1},
		{"lookup error", member(5), db.LockCaptureMembershipRow{}, lookupFailed,
			&pinRefusal{connect.CodeInternal, rpc.ReasonInternal, "internal error (ref pin-ref)"}, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			store := &pinMembershipStore{fakeQuerier: newFakeQuerier(), row: c.row, err: c.err}
			h := New(Options{Queries: store})
			ctx := rpc.WithRequestID(context.Background(), "pin-ref")
			if c.claims != nil {
				ctx = fmauth.WithClaims(ctx, c.claims)
			}
			_, err := h.GetCaptureSettings(ctx, connect.NewRequest(&capturev1.GetCaptureSettingsRequest{}))
			pinCheckRefusal(t, err, c.want)
			if store.calls != c.wantCalls {
				t.Fatalf("membership lookups = %d, want %d", store.calls, c.wantCalls)
			}
		})
	}
}
