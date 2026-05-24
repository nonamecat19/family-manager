package handler

import (
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

const outsider = "00000000-0000-4000-8000-0000000000aa"

func TestTransactionMemberMustBelongToTheFamily(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	other := seedAccount(store, "Готівка", "cash", visibilityShared, "", 0)

	_, err := h.CreateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTransactionRequest{
		Type: financev1.TransactionType_TRANSACTION_TYPE_EXPENSE, AccountId: id(account.ID),
		CategoryId: id(category.ID), Amount: &financev1.Money{AmountMinor: 10_00, CurrencyCode: "UAH"},
		MemberId: outsider,
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)

	_, err = h.TransferBetweenAccounts(ctxOf(sergiy), connect.NewRequest(&financev1.TransferBetweenAccountsRequest{
		FromAccountId: id(account.ID), ToAccountId: id(other.ID),
		Amount: &financev1.Money{AmountMinor: 10_00, CurrencyCode: "UAH"}, MemberId: outsider,
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)

	tx := seedTransaction(store, account, category, sergiy, 10_00, "2026-08-15")
	_, err = h.UpdateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateTransactionRequest{
		TransactionId: id(tx.ID), MemberId: strPtr(outsider),
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)
	if got := store.transactions[id(tx.ID)].MemberID; pgconv.UUIDString(got) != sergiy {
		t.Fatalf("member_id = %s, want it unchanged", pgconv.UUIDString(got))
	}
}

func TestTransactionMemberAcceptsTheFamilyAndTheCaller(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	delete(store.members, memberKey(pgconv.MustUUID(testFamily), pgconv.MustUUID(sergiy)))

	for _, member := range []string{olena, sergiy} {
		if _, err := h.CreateTransaction(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTransactionRequest{
			Type: financev1.TransactionType_TRANSACTION_TYPE_EXPENSE, AccountId: id(account.ID),
			CategoryId: id(category.ID), Amount: &financev1.Money{AmountMinor: 10_00, CurrencyCode: "UAH"},
			MemberId: member,
		})); err != nil {
			t.Fatalf("member_id %s refused: %v", member, err)
		}
	}
}
