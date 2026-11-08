package handler

import (
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

func expense(accountID, key string, amount int64) *connect.Request[financev1.CreateTransactionRequest] {
	return connect.NewRequest(&financev1.CreateTransactionRequest{
		Type:      financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
		AccountId: accountID, Amount: &financev1.Money{AmountMinor: amount, CurrencyCode: "UAH"},
		OccurredOn: "2026-08-30", IdempotencyKey: key,
	})
}

func TestRetryAfterAmbiguousFailureReplaysTheFirstResult(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Shared", "cash", visibilityShared, "", 0)

	first, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "intent-1", 100))
	if err != nil {
		t.Fatalf("first: %v", err)
	}
	second, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "intent-1", 100))
	if err != nil {
		t.Fatalf("retry: %v", err)
	}
	if first.Msg.Transaction.Id != second.Msg.Transaction.Id || len(store.transactions) != 1 {
		t.Fatalf("retry created a second transaction: %d", len(store.transactions))
	}
}

func TestIdempotencyKeyIsScopedByUserAndProcedure(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Shared", "cash", visibilityShared, "", 0)

	if _, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "same", 100)); err != nil {
		t.Fatalf("sergiy: %v", err)
	}
	if _, err := h.CreateTransaction(ctxOf(olena), expense(id(account.ID), "same", 100)); err != nil {
		t.Fatalf("olena: %v", err)
	}
	if len(store.transactions) != 2 {
		t.Fatalf("transactions = %d, want one per user", len(store.transactions))
	}
	if _, err := h.CreateAccount(ctxOf(sergiy), connect.NewRequest(&financev1.CreateAccountRequest{
		Name: "Card", IdempotencyKey: "same",
	})); err != nil {
		t.Fatalf("another procedure with the same key: %v", err)
	}
}

func TestIdempotencyKeyReusedWithAnotherPayloadIsRejected(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Shared", "cash", visibilityShared, "", 0)

	if _, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "k", 100)); err != nil {
		t.Fatalf("first: %v", err)
	}
	_, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "k", 200))
	if got := codeOf(t, err); got != connect.CodeInvalidArgument {
		t.Fatalf("code = %v, want invalid_argument", got)
	}
	_, err = h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), strings.Repeat("k", 201), 100))
	if got := codeOf(t, err); got != connect.CodeInvalidArgument {
		t.Fatalf("oversized key code = %v, want invalid_argument", got)
	}
}

func TestFailedCommandIsNotRemembered(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Shared", "cash", visibilityShared, "", 0)

	if _, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "k", 0)); err == nil {
		t.Fatal("expected a validation error")
	}
	if len(store.commands) != 0 {
		t.Fatalf("stored commands = %d, want none", len(store.commands))
	}
}

func TestIdempotencyKeyExpiresAfterRetention(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Shared", "cash", visibilityShared, "", 0)
	clock := testNow
	h.now = func() time.Time { return clock }

	if _, err := h.CreateTransaction(ctxOf(sergiy), expense(id(account.ID), "k", 100)); err != nil {
		t.Fatalf("first: %v", err)
	}
	clock = testNow.Add(CommandRetention - time.Minute)
	if removed, err := h.PurgeExpiredCommands(ctxOf(sergiy)); err != nil || removed != 0 {
		t.Fatalf("purge inside retention removed %d, err %v", removed, err)
	}
	clock = testNow.Add(CommandRetention)
	if removed, err := h.PurgeExpiredCommands(ctxOf(sergiy)); err != nil || removed != 1 {
		t.Fatalf("purge after retention removed %d, err %v", removed, err)
	}
}
