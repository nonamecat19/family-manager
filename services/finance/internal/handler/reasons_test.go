package handler

import (
	"context"
	"strings"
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

func TestStateRefusalsCarryReasons(t *testing.T) {
	h, store, _ := newTestHandler(t)
	group, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	seedTransaction(store, account, category, sergiy, 100_00, "2026-08-15")

	_, err := h.DeleteAccount(ctxOf(sergiy),
		connect.NewRequest(&financev1.DeleteAccountRequest{AccountId: id(account.ID)}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonAccountHasTransactions)

	_, err = h.DeleteCategory(ctxOf(sergiy),
		connect.NewRequest(&financev1.DeleteCategoryRequest{CategoryId: id(category.ID)}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonCategoryHasTransactions)

	_, err = h.DeleteCategoryGroup(ctxOf(sergiy),
		connect.NewRequest(&financev1.DeleteCategoryGroupRequest{GroupId: id(group.ID)}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonGroupNotEmpty)
}

func TestInputRefusalsCarryReasonsAndParams(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	create := func(amount int64, currency, note string) error {
		_, err := h.CreateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTransactionRequest{
			Type: financev1.TransactionType_TRANSACTION_TYPE_EXPENSE, AccountId: id(account.ID),
			CategoryId: id(category.ID), Note: note,
			Amount: &financev1.Money{AmountMinor: amount, CurrencyCode: currency},
		}))
		return err
	}

	params := wantReason(t, create(0, "UAH", ""), connect.CodeInvalidArgument, rpc.ReasonAmountNotPositive)
	if params[rpc.ParamField] != "amount" {
		t.Errorf("params = %v, want field amount", params)
	}
	params = wantReason(t, create(1, "USD", ""), connect.CodeInvalidArgument, rpc.ReasonCurrencyMismatch)
	if params["currency"] != "USD" || params["expected"] != "UAH" {
		t.Errorf("params = %v, want USD against UAH", params)
	}
	wantReason(t, create(1, "UAH", strings.Repeat("я", maxNoteRunes+1)),
		connect.CodeInvalidArgument, rpc.ReasonTextTooLong)
}
