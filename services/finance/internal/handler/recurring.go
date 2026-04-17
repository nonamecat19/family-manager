package handler

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

func advanceDue(from time.Time, interval int32, unit string, dayOfMonth int32) time.Time {
	if interval <= 0 {
		interval = 1
	}
	next := from
	switch unit {
	case "day":
		next = from.AddDate(0, 0, int(interval))
	case "week":
		next = from.AddDate(0, 0, 7*int(interval))
	case "year":
		next = addMonthsClamped(from, 12*int(interval))
	default:
		next = addMonthsClamped(from, int(interval))
	}
	if dayOfMonth > 0 && (unit == "month" || unit == "year") {
		first := time.Date(next.Year(), next.Month(), 1, 0, 0, 0, 0, next.Location())
		last := first.AddDate(0, 1, -1).Day()
		day := int(dayOfMonth)
		if day > last {
			day = last
		}
		next = time.Date(next.Year(), next.Month(), day, 0, 0, 0, 0, next.Location())
	}
	return next
}

func (h *Handler) visibleRecurring(ctx context.Context, c caller, id pgtype.UUID) (db.RecurringPayment, error) {
	row, err := h.q.GetVisibleRecurringPayment(ctx, db.GetVisibleRecurringPaymentParams{
		ID: id, FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return db.RecurringPayment{}, notFound("recurring payment")
	}
	if err != nil {
		return db.RecurringPayment{}, h.internal(ctx, err, "get recurring payment")
	}
	return row, nil
}

func (h *Handler) ListRecurringPayments(
	ctx context.Context, req *connect.Request[financev1.ListRecurringPaymentsRequest],
) (*connect.Response[financev1.ListRecurringPaymentsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	asOf, err := requireDay("as_of", req.Msg.GetAsOf(), h.today(hh), hh.loc)
	if err != nil {
		return nil, err
	}

	rows, err := h.q.ListVisibleRecurringPayments(ctx, db.ListVisibleRecurringPaymentsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
		IncludeInactive: req.Msg.GetIncludeInactive(),
	})
	if err != nil {
		return nil, h.internal(ctx, err, "list recurring payments")
	}
	out := make([]*financev1.RecurringPaymentStatus, 0, len(rows))
	for _, r := range rows {
		out = append(out, &financev1.RecurringPaymentStatus{
			Payment:   toProtoRecurring(r),
			NextDueOn: pgconv.DateString(r.NextDueOn),
			Overdue:   r.Active && r.NextDueOn.Valid && r.NextDueOn.Time.Before(asOf),
		})
	}
	return connect.NewResponse(&financev1.ListRecurringPaymentsResponse{Payments: out}), nil
}

func (h *Handler) createRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.CreateRecurringPaymentRequest],
) (*connect.Response[financev1.CreateRecurringPaymentResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg

	name := trimmed(msg.GetName())
	if name == "" {
		return nil, reject(rpc.ReasonNameRequired, nil, "name is required")
	}
	if err := checkText("name", name, maxNameRunes); err != nil {
		return nil, err
	}
	amount, err := checkAmount(msg.GetAmount())
	if err != nil {
		return nil, err
	}
	if amount == 0 {
		return nil, reject(rpc.ReasonAmountNotPositive, map[string]string{rpc.ParamField: "amount"}, "amount must be greater than zero")
	}
	accountID, err := requireUUID("account_id", msg.GetAccountId())
	if err != nil {
		return nil, err
	}
	account, err := h.visibleAccount(ctx, c, accountID)
	if err != nil {
		return nil, err
	}
	if err := checkMoneyCurrency(msg.GetAmount(), account.CurrencyCode); err != nil {
		return nil, err
	}
	categoryID, err := optionalUUID("category_id", msg.GetCategoryId())
	if err != nil {
		return nil, err
	}
	if err := h.checkCategoryKind(ctx, c, categoryID, txTypeFromProto(msg.GetType())); err != nil {
		return nil, err
	}
	memberID := c.memberID()
	if trimmed(msg.GetMemberId()) != "" {
		if memberID, err = requireUUID("member_id", msg.GetMemberId()); err != nil {
			return nil, err
		}
		if err := h.checkTransactionMember(ctx, c, memberID); err != nil {
			return nil, err
		}
	}
	nextDue, err := requireDay("next_due_on", msg.GetNextDueOn(), h.today(hh), hh.loc)
	if err != nil {
		return nil, err
	}
	cadence := msg.GetCadence()
	unit := recurrenceUnitFromProto(cadence.GetUnit())
	if unit == "" {
		unit = "month"
	}
	if cadence.GetDayOfMonth() < 0 || cadence.GetDayOfMonth() > 31 {
		return nil, reject(rpc.ReasonInvalidDayOfMonth, map[string]string{"min": "0", "max": "31"}, "cadence.day_of_month must be between 0 and 31")
	}

	params := db.CreateRecurringPaymentParams{
		FamilyID: c.familyID, Name: name, AmountMinor: amount,
		CurrencyCode: account.CurrencyCode, Type: txTypeFromProto(msg.GetType()),
		CategoryID: categoryID, AccountID: accountID, MemberID: memberID,
		IntervalCount: maxInt32(cadence.GetInterval(), 1), IntervalUnit: unit,
		DayOfMonth: cadence.GetDayOfMonth(), DayOfWeek: weekdayFromProto(cadence.GetDayOfWeek()),
		NextDueOn: pgDate(nextDue), AutoPost: msg.GetAutoPost(),
	}
	if end := trimmed(msg.GetEndOn()); end != "" {
		day, ok := parseDay(end, hh.loc)
		if !ok {
			return nil, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: "end_on"}, "end_on must be a date as YYYY-MM-DD")
		}
		params.EndOn = pgDate(day)
	}

	row, err := h.q.CreateRecurringPayment(ctx, params)
	if err != nil {
		return nil, h.internal(ctx, err, "create recurring payment")
	}
	return connect.NewResponse(&financev1.CreateRecurringPaymentResponse{
		Payment: toProtoRecurring(row),
	}), nil
}

func maxInt32(v, min int32) int32 {
	if v < min {
		return min
	}
	return v
}

func (h *Handler) updateRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.UpdateRecurringPaymentRequest],
) (*connect.Response[financev1.UpdateRecurringPaymentResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg
	id, err := requireUUID("recurring_id", msg.GetRecurringId())
	if err != nil {
		return nil, err
	}

	payment, err := h.visibleRecurring(ctx, c, id)
	if err != nil {
		return nil, err
	}

	params := db.UpdateRecurringPaymentParams{ID: id, FamilyID: c.familyID}
	if msg.Name != nil {
		name := trimmed(msg.GetName())
		if name == "" {
			return nil, reject(rpc.ReasonNameRequired, nil, "name is required")
		}
		if err := checkText("name", name, maxNameRunes); err != nil {
			return nil, err
		}
		params.Name = &name
	}
	currency := payment.CurrencyCode
	if msg.AccountId != nil {
		accountID, err := requireUUID("account_id", msg.GetAccountId())
		if err != nil {
			return nil, err
		}
		account, err := h.visibleAccount(ctx, c, accountID)
		if err != nil {
			return nil, err
		}
		params.AccountID = accountID
		if account.CurrencyCode != currency {
			if msg.Amount == nil {
				return nil, reject(rpc.ReasonAccountCurrencyRequired,
					map[string]string{"currency": account.CurrencyCode},
					"this account is in %s: send the amount in %s as well",
					account.CurrencyCode, account.CurrencyCode)
			}
			currency = account.CurrencyCode
			params.CurrencyCode = &currency
		}
	}
	if msg.Amount != nil {
		amount, err := checkAmount(msg.GetAmount())
		if err != nil {
			return nil, err
		}
		if err := checkMoneyCurrency(msg.GetAmount(), currency); err != nil {
			return nil, err
		}
		if amount <= 0 {
			return nil, reject(rpc.ReasonAmountNotPositive, map[string]string{rpc.ParamField: "amount"}, "amount must be greater than zero")
		}
		params.AmountMinor = &amount
	}
	if msg.CategoryId != nil {
		if params.CategoryID, err = optionalUUID("category_id", msg.GetCategoryId()); err != nil {
			return nil, err
		}
		if err := h.checkCategoryKind(ctx, c, params.CategoryID, payment.Type); err != nil {
			return nil, err
		}
	}
	if msg.MemberId != nil {
		if params.MemberID, err = requireUUID("member_id", msg.GetMemberId()); err != nil {
			return nil, err
		}
		if err := h.checkTransactionMember(ctx, c, params.MemberID); err != nil {
			return nil, err
		}
	}
	if cadence := msg.GetCadence(); cadence != nil {
		interval := maxInt32(cadence.GetInterval(), 1)
		params.IntervalCount = &interval
		if unit := recurrenceUnitFromProto(cadence.GetUnit()); unit != "" {
			params.IntervalUnit = &unit
		}
		if cadence.GetDayOfMonth() < 0 || cadence.GetDayOfMonth() > 31 {
			return nil, reject(rpc.ReasonInvalidDayOfMonth, map[string]string{"min": "0", "max": "31"}, "cadence.day_of_month must be between 0 and 31")
		}
		day := cadence.GetDayOfMonth()
		params.DayOfMonth = &day
		weekday := weekdayFromProto(cadence.GetDayOfWeek())
		params.DayOfWeek = &weekday
	}
	if msg.NextDueOn != nil {
		day, ok := parseDay(trimmed(msg.GetNextDueOn()), hh.loc)
		if !ok {
			return nil, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: "next_due_on"}, "next_due_on must be a date as YYYY-MM-DD")
		}
		params.NextDueOn = pgDate(day)
	}
	if msg.EndOn != nil {
		day, ok := parseDay(trimmed(msg.GetEndOn()), hh.loc)
		if !ok {
			return nil, reject(rpc.ReasonInvalidDate, map[string]string{rpc.ParamField: "end_on"}, "end_on must be a date as YYYY-MM-DD")
		}
		params.EndOn = pgDate(day)
	}
	if msg.AutoPost != nil {
		autoPost := msg.GetAutoPost()
		params.AutoPost = &autoPost
	}
	if msg.Active != nil {
		active := msg.GetActive()
		params.Active = &active
	}

	row, err := h.q.UpdateRecurringPayment(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("recurring payment")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "update recurring payment")
	}
	return connect.NewResponse(&financev1.UpdateRecurringPaymentResponse{
		Payment: toProtoRecurring(row),
	}), nil
}

func (h *Handler) deleteRecurringPayment(
	ctx context.Context, req *connect.Request[financev1.DeleteRecurringPaymentRequest],
) (*connect.Response[financev1.DeleteRecurringPaymentResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	id, err := requireUUID("recurring_id", req.Msg.GetRecurringId())
	if err != nil {
		return nil, err
	}
	if _, err := h.visibleRecurring(ctx, c, id); err != nil {
		return nil, err
	}
	rows, err := h.q.DeleteRecurringPayment(ctx, db.DeleteRecurringPaymentParams{
		ID: id, FamilyID: c.familyID,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "delete recurring payment")
	}
	if rows == 0 {
		return nil, notFound("recurring payment")
	}
	return connect.NewResponse(&financev1.DeleteRecurringPaymentResponse{}), nil
}

func (h *Handler) postRecurringOccurrence(
	ctx context.Context, req *connect.Request[financev1.PostRecurringOccurrenceRequest],
) (*connect.Response[financev1.PostRecurringOccurrenceResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg
	id, err := requireUUID("recurring_id", msg.GetRecurringId())
	if err != nil {
		return nil, err
	}

	payment, err := h.visibleRecurring(ctx, c, id)
	if err != nil {
		return nil, err
	}
	dueOn, err := requireDay("due_on", msg.GetDueOn(), payment.NextDueOn.Time, hh.loc)
	if err != nil {
		return nil, err
	}

	amount := payment.AmountMinor
	if msg.GetAmountOverride() != nil {
		if amount, err = checkAmount(msg.GetAmountOverride()); err != nil {
			return nil, err
		}
		if err := checkMoneyCurrency(msg.GetAmountOverride(), payment.CurrencyCode); err != nil {
			return nil, err
		}
	}

	already, err := h.q.CountTransactionsForRecurringOccurrence(ctx,
		db.CountTransactionsForRecurringOccurrenceParams{
			FamilyID: c.familyID, RecurringID: payment.ID, OccurredOn: pgDate(dueOn),
		})
	if err != nil {
		return nil, h.internal(ctx, err, "count recurring occurrence")
	}
	if already > 0 {
		return connect.NewResponse(&financev1.PostRecurringOccurrenceResponse{
			NextDueOn: pgconv.DateString(payment.NextDueOn),
		}), nil
	}

	if err := h.checkPostingMember(ctx, c.familyID, payment.MemberID, c.userID); err != nil {
		return nil, err
	}

	next := advanceDue(dueOn, payment.IntervalCount, payment.IntervalUnit, payment.DayOfMonth)

	var row db.Transaction
	var updated db.RecurringPayment
	var view transactionView
	var before, after budgetImpact
	err = h.tx.InTx(ctx, func(q db.Querier) error {
		var err error
		before, err = h.affectedBudgetsWithQuerier(ctx, q, c, hh, payment.CategoryID, dueOn)
		if err != nil {
			return err
		}
		created, err := q.CreateTransaction(ctx, db.CreateTransactionParams{
			FamilyID: c.familyID, Type: payment.Type, AccountID: payment.AccountID,
			CategoryID: payment.CategoryID, AmountMinor: amount,
			CurrencyCode: payment.CurrencyCode, Note: payment.Name,
			OccurredOn: pgDate(dueOn), MemberID: payment.MemberID,
			CreatedByUserID: c.userID, RecurringID: payment.ID,
		})
		if err != nil {
			return err
		}
		row = created
		view, err = h.attachGroupWithQuerier(ctx, q, c, row)
		if err != nil {
			return err
		}
		updated, err = q.AdvanceRecurringPayment(ctx, db.AdvanceRecurringPaymentParams{
			ID: payment.ID, FamilyID: c.familyID,
			NextDueOn: pgDate(next), LastPostedOn: pgDate(dueOn),
		})
		if err != nil {
			return err
		}
		after, err = h.affectedBudgetsWithQuerier(ctx, q, c, hh, payment.CategoryID, dueOn)
		if err != nil {
			return err
		}
		if err := enqueueFinanceEvent(ctx, q, c.familyID, subjectTransactionCreated, &financev1.TransactionCreatedEvent{
			FamilyId: c.family, TransactionId: pgconv.UUIDString(view.row.ID),
			MemberId: pgconv.UUIDString(view.row.MemberID), AccountId: pgconv.UUIDString(view.row.AccountID),
			CategoryId: pgconv.UUIDString(view.row.CategoryID), GroupId: pgconv.UUIDString(view.groupID),
			Type: txTypeToProto(view.row.Type), Amount: money(view.row.AmountMinor, view.row.CurrencyCode),
			OccurredOn: pgconv.DateString(view.row.OccurredOn), TemplateId: pgconv.UUIDString(view.row.TemplateID),
			ActorUserId: c.user, OccurredAt: h.timestamp(),
		}); err != nil {
			return err
		}
		private := true
		if account, accountErr := q.GetVisibleAccount(ctx, db.GetVisibleAccountParams{
			ID: payment.AccountID, FamilyID: c.familyID, ViewerMemberID: c.memberID(),
		}); accountErr == nil {
			private = account.Visibility != visibilityShared
		}
		if err := h.enqueueBudgetChanges(ctx, q, c, before, after, pgconv.UUIDString(row.ID), private); err != nil {
			return err
		}
		return enqueueFinanceEvent(ctx, q, c.familyID, subjectRecurringPosted, &financev1.RecurringPostedEvent{
			FamilyId: c.family, RecurringId: pgconv.UUIDString(payment.ID),
			TransactionId: pgconv.UUIDString(row.ID), DueOn: dueOn.Format(dateLayout),
			NextDueOn: pgconv.DateString(updated.NextDueOn), OccurredAt: h.timestamp(),
		})
	})
	if err != nil {
		return nil, h.internal(ctx, err, "post recurring occurrence")
	}

	return connect.NewResponse(&financev1.PostRecurringOccurrenceResponse{
		Transaction: toProtoTransaction(view),
		NextDueOn:   pgconv.DateString(updated.NextDueOn),
	}), nil
}

func (h *Handler) skipRecurringOccurrence(
	ctx context.Context, req *connect.Request[financev1.SkipRecurringOccurrenceRequest],
) (*connect.Response[financev1.SkipRecurringOccurrenceResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	id, err := requireUUID("recurring_id", req.Msg.GetRecurringId())
	if err != nil {
		return nil, err
	}
	payment, err := h.visibleRecurring(ctx, c, id)
	if err != nil {
		return nil, err
	}
	dueOn, err := requireDay("due_on", req.Msg.GetDueOn(), payment.NextDueOn.Time, hh.loc)
	if err != nil {
		return nil, err
	}

	next := advanceDue(dueOn, payment.IntervalCount, payment.IntervalUnit, payment.DayOfMonth)
	updated, err := h.q.AdvanceRecurringPayment(ctx, db.AdvanceRecurringPaymentParams{
		ID: payment.ID, FamilyID: c.familyID,
		NextDueOn: pgDate(next), LastPostedOn: pgtype.Date{},
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("recurring payment")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "skip recurring occurrence")
	}
	return connect.NewResponse(&financev1.SkipRecurringOccurrenceResponse{
		NextDueOn: pgconv.DateString(updated.NextDueOn),
	}), nil
}
