package handler

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

func wantReason(t *testing.T, err error, code connect.Code, reason string) map[string]string {
	t.Helper()
	got, params, _ := rpc.ReasonOf(err)
	if connect.CodeOf(err) != code || got != reason {
		t.Fatalf("error = %v with reason %q, want %v %q", err, got, code, reason)
	}
	return params
}

func TestAccessRefusalsCarryReasons(t *testing.T) {
	h, _, _ := newTestHandler(t)
	_, err := h.ListAccounts(withClaims(context.Background(), sergiy, ""),
		connect.NewRequest(&financev1.ListAccountsRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonNoFamily)

	_, err = h.GetAccount(ctxOf(sergiy), connect.NewRequest(&financev1.GetAccountRequest{AccountId: otherFam}))
	wantReason(t, err, connect.CodeNotFound, "account_not_found")
}

func TestReadBeforeSetupCarriesAReason(t *testing.T) {
	store := newFakeStore()
	h := New(Options{Queries: store, Tx: store, Now: func() time.Time { return testNow }})

	_, err := h.ListAccounts(ctxOf(sergiy), connect.NewRequest(&financev1.ListAccountsRequest{}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonFinanceNotSetUp)
}
