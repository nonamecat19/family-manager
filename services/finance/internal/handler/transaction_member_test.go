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

func TestPlannedMemberMustBelongToTheFamily(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)

	_, err := h.CreateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTemplateRequest{
		Label: "Кава", AccountId: id(account.ID), CategoryId: id(category.ID),
		Type:     financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
		Amount:   &financev1.Money{AmountMinor: 50_00, CurrencyCode: "UAH"},
		MemberId: outsider,
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)

	_, err = h.CreateRecurringPayment(ctxOf(sergiy), connect.NewRequest(&financev1.CreateRecurringPaymentRequest{
		Name: "Оренда", AccountId: id(account.ID),
		Type:      financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
		Amount:    &financev1.Money{AmountMinor: 10_000_00, CurrencyCode: "UAH"},
		NextDueOn: "2026-09-05", MemberId: outsider,
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)

	_, err = h.CreateInstallment(ctxOf(sergiy), connect.NewRequest(&financev1.CreateInstallmentRequest{
		Name: "iPhone", Total: &financev1.Money{AmountMinor: 30_000_00, CurrencyCode: "UAH"},
		Months: 6, AccountId: id(account.ID), PurchasedOn: "2026-05-20", FirstDueOn: "2026-09-05",
		MemberId: outsider,
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)

	if len(store.templates) != 0 || len(store.recurring) != 0 || len(store.installments) != 0 {
		t.Fatalf("stored %d templates, %d recurring, %d installments, want none",
			len(store.templates), len(store.recurring), len(store.installments))
	}
}

func TestPlannedMemberUpdateMustBelongToTheFamily(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)

	tpl, err := h.CreateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTemplateRequest{
		Label: "Кава", AccountId: id(account.ID), CategoryId: id(category.ID),
		Type:   financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
		Amount: &financev1.Money{AmountMinor: 50_00, CurrencyCode: "UAH"},
	}))
	if err != nil {
		t.Fatalf("CreateTemplate: %v", err)
	}
	_, err = h.UpdateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateTemplateRequest{
		TemplateId: tpl.Msg.GetTemplate().GetId(), MemberId: strPtr(outsider),
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)
	if got := pgconv.UUIDString(store.templates[tpl.Msg.GetTemplate().GetId()].MemberID); got != sergiy {
		t.Fatalf("template member_id = %s, want it unchanged", got)
	}

	rent := seedRecurring(store, "Оренда", account, 10_000_00)
	before := store.recurring[id(rent.ID)].MemberID
	_, err = h.UpdateRecurringPayment(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateRecurringPaymentRequest{
		RecurringId: id(rent.ID), MemberId: strPtr(outsider),
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)
	if got := store.recurring[id(rent.ID)].MemberID; got != before {
		t.Fatalf("recurring member_id = %s, want it unchanged", pgconv.UUIDString(got))
	}

	inst := createInstallment(t, h, account, 30_000_00, 6, "2026-09-05")
	_, err = h.UpdateInstallment(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateInstallmentRequest{
		InstallmentId: inst.GetId(), MemberId: strPtr(outsider),
	}))
	wantReason(t, err, connect.CodeInvalidArgument, rpc.ReasonMemberNotInFamily)
	if got := pgconv.UUIDString(store.installments[inst.GetId()].MemberID); got != sergiy {
		t.Fatalf("installment member_id = %s, want it unchanged", got)
	}
}

func TestPlannedMemberAcceptsTheFamilyAndTheCaller(t *testing.T) {
	h, store, _ := newTestHandler(t)
	_, category := seedGroupAndCategory(store, "Їжа", "Продукти")
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	delete(store.members, memberKey(pgconv.MustUUID(testFamily), pgconv.MustUUID(sergiy)))

	for _, member := range []string{olena, sergiy} {
		tpl, err := h.CreateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTemplateRequest{
			Label: "Кава " + member, AccountId: id(account.ID), CategoryId: id(category.ID),
			Type:     financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
			Amount:   &financev1.Money{AmountMinor: 50_00, CurrencyCode: "UAH"},
			MemberId: member,
		}))
		if err != nil {
			t.Fatalf("template member_id %s refused: %v", member, err)
		}
		if _, err := h.UpdateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateTemplateRequest{
			TemplateId: tpl.Msg.GetTemplate().GetId(), MemberId: strPtr(member),
		})); err != nil {
			t.Fatalf("template update member_id %s refused: %v", member, err)
		}
		rec, err := h.CreateRecurringPayment(ctxOf(sergiy), connect.NewRequest(&financev1.CreateRecurringPaymentRequest{
			Name: "Оренда", AccountId: id(account.ID),
			Type:      financev1.TransactionType_TRANSACTION_TYPE_EXPENSE,
			Amount:    &financev1.Money{AmountMinor: 10_000_00, CurrencyCode: "UAH"},
			NextDueOn: "2026-09-05", MemberId: member,
		}))
		if err != nil {
			t.Fatalf("recurring member_id %s refused: %v", member, err)
		}
		if _, err := h.UpdateRecurringPayment(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateRecurringPaymentRequest{
			RecurringId: rec.Msg.GetPayment().GetId(), MemberId: strPtr(member),
		})); err != nil {
			t.Fatalf("recurring update member_id %s refused: %v", member, err)
		}
		inst, err := h.CreateInstallment(ctxOf(sergiy), connect.NewRequest(&financev1.CreateInstallmentRequest{
			Name: "iPhone", Total: &financev1.Money{AmountMinor: 30_000_00, CurrencyCode: "UAH"},
			Months: 6, AccountId: id(account.ID), PurchasedOn: "2026-05-20", FirstDueOn: "2026-09-05",
			MemberId: member,
		}))
		if err != nil {
			t.Fatalf("installment member_id %s refused: %v", member, err)
		}
		if _, err := h.UpdateInstallment(ctxOf(sergiy), connect.NewRequest(&financev1.UpdateInstallmentRequest{
			InstallmentId: inst.Msg.GetInstallment().GetId(), MemberId: strPtr(member),
		})); err != nil {
			t.Fatalf("installment update member_id %s refused: %v", member, err)
		}
	}
}
