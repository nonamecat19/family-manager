package handler

import (
	"context"
	"errors"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

type pinRevisionStore struct {
	*fakeStore
	row   db.GetMemberRevisionRow
	err   error
	calls int
}

func (s *pinRevisionStore) GetMemberRevision(context.Context, db.GetMemberRevisionParams) (db.GetMemberRevisionRow, error) {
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
		return &fmauth.Claims{UserID: sergiy, FamilyID: testFamily, MembershipGeneration: generation}
	}
	cases := []struct {
		name      string
		claims    *fmauth.Claims
		row       db.GetMemberRevisionRow
		err       error
		want      *pinRefusal
		wantCalls int
	}{
		{"no claims", nil, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "auth: no verified claims on context"}, 0},
		{"empty subject", &fmauth.Claims{FamilyID: testFamily}, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "token has no subject"}, 0},
		{"empty subject and family", &fmauth.Claims{}, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "token has no subject"}, 0},
		{"empty family", &fmauth.Claims{UserID: sergiy}, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "caller belongs to no family"}, 0},
		{"non-uuid family", &fmauth.Claims{UserID: sergiy, FamilyID: "family-1"}, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}, 0},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: testFamily}, db.GetMemberRevisionRow{}, nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "token subject is not a uuid"}, 0},
		{"removed after the token", member(4), db.GetMemberRevisionRow{Revision: 5, Removed: true}, nil,
			&pinRefusal{connect.CodeFailedPrecondition, rpc.ReasonMembershipStale, "this membership has ended; sign in again"}, 1},
		{"removed at the token's generation", member(5), db.GetMemberRevisionRow{Revision: 5, Removed: true}, nil, nil, 1},
		{"removed before the token", member(6), db.GetMemberRevisionRow{Revision: 5, Removed: true}, nil, nil, 1},
		{"joined after the token", member(4), db.GetMemberRevisionRow{Revision: 5}, nil, nil, 1},
		{"no revision row", member(0), db.GetMemberRevisionRow{}, pgx.ErrNoRows, nil, 1},
		{"lookup error", member(4), db.GetMemberRevisionRow{}, lookupFailed,
			&pinRefusal{connect.CodeInternal, rpc.ReasonInternal, "internal error (ref pin-ref)"}, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, fake, _ := newTestHandler(t)
			store := &pinRevisionStore{fakeStore: fake, row: c.row, err: c.err}
			h := New(Options{Queries: store, Tx: fake, Now: func() time.Time { return testNow }})
			ctx := rpc.WithRequestID(context.Background(), "pin-ref")
			if c.claims != nil {
				ctx = fmauth.WithClaims(ctx, c.claims)
			}
			_, err := h.GetFinanceSettings(ctx, connect.NewRequest(&financev1.GetFinanceSettingsRequest{}))
			pinCheckRefusal(t, err, c.want)
			if store.calls != c.wantCalls {
				t.Fatalf("revision lookups = %d, want %d", store.calls, c.wantCalls)
			}
		})
	}
}
