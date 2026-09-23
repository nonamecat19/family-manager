package handler

import (
	"math"
	"testing"

	"connectrpc.com/connect"

	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

func TestAmountsBeyondTheLimitAreRefused(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	other := seedAccount(store, "Cash", "cash", visibilityShared, "", 0)

	for _, amount := range []int64{maxAmountMinor + 1, math.MaxInt64} {
		_, err := h.CreateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTransactionRequest{
			Type: financev1.TransactionType_TRANSACTION_TYPE_EXPENSE, AccountId: id(account.ID),
			CategoryId: id(category.ID),
			Amount:     &financev1.Money{AmountMinor: amount, CurrencyCode: "UAH"},
		}))
		if got := codeOf(t, err); got != connect.CodeInvalidArgument {
			t.Errorf("CreateTransaction(%d) code = %v, want InvalidArgument", amount, got)
		}

		_, err = h.TransferBetweenAccounts(ctxOf(sergiy), connect.NewRequest(&financev1.TransferBetweenAccountsRequest{
			FromAccountId: id(account.ID), ToAccountId: id(other.ID),
			Amount: &financev1.Money{AmountMinor: amount, CurrencyCode: "UAH"},
		}))
		if got := codeOf(t, err); got != connect.CodeInvalidArgument {
			t.Errorf("TransferBetweenAccounts(%d) code = %v, want InvalidArgument", amount, got)
		}

		for _, opening := range []int64{amount, -amount} {
			_, err = h.CreateAccount(ctxOf(sergiy), connect.NewRequest(&financev1.CreateAccountRequest{
				Name: "Huge", Kind: financev1.AccountKind_ACCOUNT_KIND_CASH,
				Visibility:     financev1.AccountVisibility_ACCOUNT_VISIBILITY_SHARED,
				OpeningBalance: &financev1.Money{AmountMinor: opening, CurrencyCode: "UAH"},
			}))
			if got := codeOf(t, err); got != connect.CodeInvalidArgument {
				t.Errorf("CreateAccount(opening %d) code = %v, want InvalidArgument", opening, got)
			}

			_, err = h.UpdateAccount(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateAccountRequest{
				AccountId:      id(account.ID),
				OpeningBalance: &financev1.Money{AmountMinor: opening, CurrencyCode: "UAH"},
			}))
			if got := codeOf(t, err); got != connect.CodeInvalidArgument {
				t.Errorf("UpdateAccount(opening %d) code = %v, want InvalidArgument", opening, got)
			}
		}
	}
}

func TestAmountsAtTheLimitAreAccepted(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)

	if _, err := h.CreateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTransactionRequest{
		Type: financev1.TransactionType_TRANSACTION_TYPE_EXPENSE, AccountId: id(account.ID),
		CategoryId: id(category.ID),
		Amount:     &financev1.Money{AmountMinor: maxAmountMinor, CurrencyCode: "UAH"},
	})); err != nil {
		t.Fatalf("CreateTransaction at the limit: %v", err)
	}
	if _, err := h.CreateAccount(ctxOf(sergiy), connect.NewRequest(&financev1.CreateAccountRequest{
		Name: "Debt", Kind: financev1.AccountKind_ACCOUNT_KIND_CASH,
		Visibility:     financev1.AccountVisibility_ACCOUNT_VISIBILITY_SHARED,
		OpeningBalance: &financev1.Money{AmountMinor: -maxAmountMinor, CurrencyCode: "UAH"},
	})); err != nil {
		t.Fatalf("CreateAccount with a negative opening balance at the limit: %v", err)
	}
}
