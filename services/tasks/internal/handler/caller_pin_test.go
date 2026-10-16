package handler

import (
	"context"
	"errors"
	"testing"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
)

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

func TestPinCallerRefusals(t *testing.T) {
	cases := []struct {
		name   string
		claims *fmauth.Claims
		want   *pinRefusal
	}{
		{"no claims", nil,
			&pinRefusal{connect.CodeUnauthenticated, "", "auth: no verified claims on context"}},
		{"empty subject", &fmauth.Claims{FamilyID: testFamily},
			&pinRefusal{connect.CodeUnauthenticated, "", "token has no subject"}},
		{"empty subject and family", &fmauth.Claims{},
			&pinRefusal{connect.CodeUnauthenticated, "", "token has no subject"}},
		{"blank subject", &fmauth.Claims{UserID: " ", FamilyID: testFamily},
			&pinRefusal{connect.CodeUnauthenticated, "", "token subject is not a uuid"}},
		{"empty family", &fmauth.Claims{UserID: sergiy},
			&pinRefusal{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "caller belongs to no family"}},
		{"empty family and non-uuid subject", &fmauth.Claims{UserID: "user-1"},
			&pinRefusal{connect.CodeFailedPrecondition, rpc.ReasonNoFamily, "caller belongs to no family"}},
		{"non-uuid family", &fmauth.Claims{UserID: sergiy, FamilyID: "family-1"},
			&pinRefusal{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}},
		{"non-uuid subject", &fmauth.Claims{UserID: "user-1", FamilyID: testFamily},
			&pinRefusal{connect.CodeUnauthenticated, "", "token subject is not a uuid"}},
		{"family checked before subject", &fmauth.Claims{UserID: "user-1", FamilyID: "family-1"},
			&pinRefusal{connect.CodeUnauthenticated, "", "token family_id is not a uuid"}},
		{"member", &fmauth.Claims{UserID: sergiy, FamilyID: testFamily}, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			h, _, _ := newTestHandler(t)
			ctx := context.Background()
			if c.claims != nil {
				ctx = fmauth.WithClaims(ctx, c.claims)
			}
			_, err := h.GetFamilySettings(ctx, connect.NewRequest(&tasksv1.GetFamilySettingsRequest{}))
			pinCheckRefusal(t, err, c.want)
			_, err = h.caller(ctx)
			pinCheckRefusal(t, err, c.want)
		})
	}
}

func TestPinCallerCarriesTheClaims(t *testing.T) {
	h, _, _ := newTestHandler(t)
	ctx := fmauth.WithClaims(context.Background(), &fmauth.Claims{
		UserID: sergiy, FamilyID: testFamily, Email: "s@example.com", MembershipGeneration: 7,
	})
	got, err := h.caller(ctx)
	if err != nil {
		t.Fatal(err)
	}
	want := caller{
		family: testFamily, user: sergiy, email: "s@example.com", generation: 7,
		familyID: pgconv.MustUUID(testFamily), userID: pgconv.MustUUID(sergiy),
	}
	if got != want {
		t.Fatalf("caller = %+v, want %+v", got, want)
	}
}

func TestPinCallerDoesNotTouchTheStoreWhenRefused(t *testing.T) {
	h, store, _ := newTestHandler(t)
	ctx := fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: sergiy, FamilyID: "family-1"})
	before := len(store.membershipStates)
	if _, err := h.GetFamilySettings(ctx, connect.NewRequest(&tasksv1.GetFamilySettingsRequest{})); err == nil {
		t.Fatal("a non-uuid family was accepted")
	}
	if len(store.membershipStates) != before {
		t.Fatalf("membership rows = %d, want %d: a refused caller must not reach the store", len(store.membershipStates), before)
	}
}
