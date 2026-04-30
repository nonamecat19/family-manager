package handler

import (
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgconn"

	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

func TestMemberLockTimeoutAnswersUnavailable(t *testing.T) {
	h, store, _ := newTestHandler(t)
	store.failOn["LockMember"] = &pgconn.PgError{Code: "55P03", Message: "canceling statement due to lock timeout"}

	_, err := h.ListMembers(ctxOf(outsider), connect.NewRequest(&financev1.ListMembersRequest{}))
	if got := connect.CodeOf(err); got != connect.CodeUnavailable {
		t.Fatalf("code = %v (%v), want unavailable", got, err)
	}
}

func TestNewRefusesWiringWithoutTransactions(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("New without Tx did not panic")
		}
	}()
	New(Options{Queries: newFakeStore()})
}
