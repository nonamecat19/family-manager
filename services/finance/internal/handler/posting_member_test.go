package handler

import (
	"testing"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

const formerMember = "00000000-0000-4000-8000-0000000000bb"

func markFormerMember(store *fakeStore) {
	store.revisions[memberKey(pgconv.MustUUID(testFamily), pgconv.MustUUID(formerMember))] =
		db.GetMemberRevisionRow{Revision: 3, Removed: true}
}

func TestLogTemplateRefusesAStoredOutsideMember(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	created, err := h.CreateTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.CreateTemplateRequest{
		Label: "Кава", AccountId: id(account.ID),
		Amount: &financev1.Money{AmountMinor: 50_00, CurrencyCode: "UAH"},
	}))
	if err != nil {
		t.Fatalf("CreateTemplate: %v", err)
	}
	tplID := created.Msg.Template.Id
	row := store.templates[tplID]
	row.MemberID = pgconv.MustUUID(outsider)
	store.templates[tplID] = row

	_, err = h.LogTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.LogTemplateRequest{TemplateId: tplID}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMemberNotInFamily)
	if len(store.transactions) != 0 {
		t.Fatalf("transactions = %d, want none", len(store.transactions))
	}
	if got := pgconv.UUIDString(store.templates[tplID].MemberID); got != outsider {
		t.Fatalf("template member_id = %s, want the stored row left as it was", got)
	}

	markFormerMember(store)
	row.MemberID = pgconv.MustUUID(formerMember)
	store.templates[tplID] = row
	if _, err := h.LogTemplate(ctxOf(sergiy), connect.NewRequest(&financev1.LogTemplateRequest{TemplateId: tplID})); err != nil {
		t.Fatalf("LogTemplate for a former member: %v", err)
	}
}

func TestPostRecurringRefusesAStoredOutsideMember(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	rent := seedRecurring(store, "Оренда", account, 10_000_00)
	rent.MemberID = pgconv.MustUUID(outsider)
	store.recurring[id(rent.ID)] = rent

	_, err := h.PostRecurringOccurrence(ctxOf(sergiy), connect.NewRequest(&financev1.PostRecurringOccurrenceRequest{
		RecurringId: id(rent.ID), DueOn: "2026-08-05",
	}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMemberNotInFamily)
	if len(store.transactions) != 0 {
		t.Fatalf("transactions = %d, want none", len(store.transactions))
	}
	if got := pgconv.DateString(store.recurring[id(rent.ID)].NextDueOn); got != "2026-08-05" {
		t.Fatalf("next_due_on = %s, want it unchanged", got)
	}

	rent.MemberID = pgconv.MustUUID(olena)
	store.recurring[id(rent.ID)] = rent
	if _, err := h.PostRecurringOccurrence(ctxOf(sergiy), connect.NewRequest(&financev1.PostRecurringOccurrenceRequest{
		RecurringId: id(rent.ID), DueOn: "2026-08-05",
	})); err != nil {
		t.Fatalf("PostRecurringOccurrence for a member: %v", err)
	}
}

func TestPostSubscriptionRefusesAStoredOutsideMember(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	resp, err := h.CreateSubscription(ctxOf(sergiy), connect.NewRequest(&financev1.CreateSubscriptionRequest{
		Name: "Music", Amount: &financev1.Money{AmountMinor: 120_00, CurrencyCode: "UAH"},
		AccountId: id(account.ID), Cadence: &financev1.Cadence{Interval: 1, Unit: financev1.RecurrenceUnit_RECURRENCE_UNIT_MONTH, DayOfMonth: 1},
		NextDueOn: "2026-08-01",
	}))
	if err != nil {
		t.Fatalf("CreateSubscription: %v", err)
	}
	sub := resp.Msg.Subscription
	row := store.subscriptions[sub.Id]
	row.MemberID = pgconv.MustUUID(outsider)
	store.subscriptions[sub.Id] = row

	_, err = h.PostSubscriptionOccurrence(ctxOf(sergiy), connect.NewRequest(&financev1.PostSubscriptionOccurrenceRequest{
		SubscriptionId: sub.Id, DueOn: "2026-08-01",
	}))
	wantReason(t, err, connect.CodeFailedPrecondition, rpc.ReasonMemberNotInFamily)
	if got := len(installmentTransactions(store, sub.CategoryId)); got != 0 {
		t.Fatalf("payments = %d, want none", got)
	}
}

func TestSchedulerSkipsAutomaticSubscriptionsForAnOutsideMember(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	resp, err := h.CreateSubscription(ctxOf(sergiy), connect.NewRequest(&financev1.CreateSubscriptionRequest{
		Name: "Music", Amount: &financev1.Money{AmountMinor: 120_00, CurrencyCode: "UAH"},
		AccountId: id(account.ID), Cadence: &financev1.Cadence{Interval: 1, Unit: financev1.RecurrenceUnit_RECURRENCE_UNIT_MONTH, DayOfMonth: 1},
		NextDueOn: "2026-09-01", AutoPost: true,
	}))
	if err != nil {
		t.Fatalf("CreateSubscription: %v", err)
	}
	sub := resp.Msg.Subscription
	row := store.subscriptions[sub.Id]
	row.MemberID = pgconv.MustUUID(outsider)
	row.NextDueOn = day("2026-08-01")
	store.subscriptions[sub.Id] = row

	if posted, err := h.PostDueSubscriptions(ctxOf(sergiy)); err != nil || posted != 0 {
		t.Fatalf("posted = %d, error = %v, want nothing posted", posted, err)
	}
	if got := len(installmentTransactions(store, sub.CategoryId)); got != 0 {
		t.Fatalf("payments = %d, want none", got)
	}
	if got := pgconv.DateString(store.subscriptions[sub.Id].NextDueOn); got != "2026-08-01" {
		t.Fatalf("next_due_on = %s, want the held payment left due", got)
	}

	markFormerMember(store)
	row.MemberID = pgconv.MustUUID(formerMember)
	store.subscriptions[sub.Id] = row
	if posted, err := h.PostDueSubscriptions(ctxOf(sergiy)); err != nil || posted != 1 {
		t.Fatalf("posted = %d, error = %v, want one payment for a former member", posted, err)
	}
}

func TestSchedulerSkipsInstallmentsForAnOutsideMember(t *testing.T) {
	h, store, _ := newTestHandler(t)
	account := seedAccount(store, "Mono", "card", visibilityShared, "", 0)
	inst := createInstallment(t, h, account, 1_200_00, 12, "2026-09-30")
	row := store.installments[inst.Id]
	row.MemberID = pgconv.MustUUID(outsider)
	row.NextDueOn = day("2026-08-30")
	store.installments[inst.Id] = row

	if posted, err := h.PostDueInstallments(ctxOf(sergiy)); err != nil || posted != 0 {
		t.Fatalf("posted = %d, error = %v, want nothing posted", posted, err)
	}
	if got := len(installmentTransactions(store, inst.CategoryId)); got != 0 {
		t.Fatalf("payments = %d, want none", got)
	}

	row.MemberID = pgtype.UUID{}
	store.installments[inst.Id] = row
	if posted, err := h.PostDueInstallments(ctxOf(sergiy)); err != nil || posted != 1 {
		t.Fatalf("posted = %d, error = %v, want one payment without a member", posted, err)
	}
}
