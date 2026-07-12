package handler

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	notificationsv1 "github.com/nnc/family-manager/sdk/go/notifications/v1"
	"github.com/nnc/family-manager/services/notifications/db"
	"github.com/nnc/family-manager/services/notifications/internal/dbtest"
)

type pinRevisionStore struct {
	*dbtest.Fake
	row   db.GetUserFamilyRevisionRow
	err   error
	calls int
}

func (s *pinRevisionStore) GetUserFamilyRevision(context.Context, db.GetUserFamilyRevisionParams) (db.GetUserFamilyRevisionRow, error) {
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
		return &fmauth.Claims{UserID: alice, FamilyID: family, MembershipGeneration: generation}
	}
	cases := []struct {
		name      string
		claims    *fmauth.Claims
		row       db.GetUserFamilyRevisionRow
		err       error
		want      *pinRefusal
		wantCalls int
	}{
		{"no claims", nil, db.GetUserFamilyRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "auth: no verified claims on context"}, 0},
		{"empty subject is not refused", &fmauth.Claims{FamilyID: family}, db.GetUserFamilyRevisionRow{}, pgx.ErrNoRows, nil, 1},
		{"empty family skips the membership check", &fmauth.Claims{UserID: alice}, db.GetUserFamilyRevisionRow{}, nil, nil, 0},
		{"non-uuid family skips the membership check", &fmauth.Claims{UserID: alice, FamilyID: "family-1"},
			db.GetUserFamilyRevisionRow{Revision: 9, Removed: true}, nil, nil, 0},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: family}, db.GetUserFamilyRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "token subject is not a user id"}, 0},
		{"removed after the token", member(4), db.GetUserFamilyRevisionRow{Revision: 5, Removed: true}, nil,
			&pinRefusal{connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, "this membership has ended; sign in again"}, 1},
		{"removed at the token's generation", member(5), db.GetUserFamilyRevisionRow{Revision: 5, Removed: true}, nil, nil, 1},
		{"removed before the token", member(6), db.GetUserFamilyRevisionRow{Revision: 5, Removed: true}, nil, nil, 1},
		{"joined after the token", member(4), db.GetUserFamilyRevisionRow{Revision: 5}, nil, nil, 1},
		{"no revision row", member(0), db.GetUserFamilyRevisionRow{}, pgx.ErrNoRows, nil, 1},
		{"lookup error", member(4), db.GetUserFamilyRevisionRow{}, lookupFailed,
			&pinRefusal{connect.CodeInternal, rpc.ReasonInternal, "internal error (ref pin-ref)"}, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			fake := dbtest.New()
			store := &pinRevisionStore{Fake: fake, row: c.row, err: c.err}
			h := New(Options{Queries: store, Tx: fake})
			ctx := rpc.WithRequestID(context.Background(), "pin-ref")
			if c.claims != nil {
				ctx = fmauth.WithClaims(ctx, c.claims)
			}
			_, err := h.RegisterPushToken(ctx, register(tokenA, notificationsv1.App_APP_FINANCE))
			pinCheckRefusal(t, err, c.want)
			if store.calls != c.wantCalls {
				t.Fatalf("revision lookups = %d, want %d", store.calls, c.wantCalls)
			}
		})
	}
}
