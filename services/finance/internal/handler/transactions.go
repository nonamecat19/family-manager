package handler

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
)

func (h *Handler) CreateTransaction(
	ctx context.Context, req *connect.Request[financev1.CreateTransactionRequest],
) (*connect.Response[financev1.CreateTransactionResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg

	// Check idempotency key if provided
	idempotencyKey := msg.GetIdempotencyKey()
	if idempotencyKey != "" {
		// Compute request hash (excluding idempotency_key field)
		requestHash, err := computeRequestHash(msg)
		if err != nil {
			return nil, h.internal(ctx, err, "compute request hash")
		}

		// Check if we have a cached response for this key with hash verification
		cachedResult, err := h.q.GetIdempotencyKeyWithHash(ctx, db.GetIdempotencyKeyWithHashParams{
			FamilyID: c.familyID,
			Key:      idempotencyKey,
		})
		if err == nil {
			// Key exists, verify request hash matches
			if cachedResult.RequestHash == requestHash && cachedResult.Operation == "CreateTransaction" {
				var cachedResp financev1.CreateTransactionResponse
				if err := proto.Unmarshal(cachedResult.ResponseBody, &cachedResp); err == nil {
					// Return cached response
					return connect.NewResponse(&cachedResp), nil
				}
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, h.internal(ctx, err, "get idempotency key")
		}

		// Store the request hash for later comparison if key doesn't exist or hash differs
		// We'll store it after successful creation
	}

	txType := txTypeFromProto(msg.GetType())
	if txType == kindTransfer {
		return nil, invalid("use TransferBetweenAccounts for a transfer")
	}
	accountID, err := requireUUID("account_id", msg.GetAccountId())
	if err != nil {
		return nil, err
	}
	categoryID, err := optionalUUID("category_id", msg.GetCategoryId())
	if err != nil {
		return nil, err
	}
	amount, err := checkAmount(msg.GetAmount())
	if err != nil {
		return nil, err
	}
	if amount == 0 {
		return nil, invalid("amount must be greater than zero")
	}
	if err := checkText("note", msg.GetNote(), maxNoteRunes); err != nil {
		return nil, err
	}
	if err := checkText("merchant", msg.GetMerchant(), maxMerchantRunes); err != nil {
		return nil, err
	}

	account, err := h.visibleAccount(ctx, c, accountID)
	if err != nil {
		return nil, err
	}
	if account.Archived {
		return nil, connect.NewError(connect.CodeFailedPrecondition,
			errors.New("this account is archived; unarchive it before adding transactions"))
	}
	if err := checkMoneyCurrency(msg.GetAmount(), account.CurrencyCode); err != nil {
		return nil, err
	}
	if err := h.checkCategoryKind(ctx, c, categoryID, txType); err != nil {
		return nil, err
	}

	memberID := c.memberID()
	if trimmed(msg.GetMemberId()) != "" {
		if memberID, err = requireUUID("member_id", msg.GetMemberId()); err != nil {
			return nil, err
		}
	}
	templateID, err := optionalUUID("template_id", msg.GetTemplateId())
	if err != nil {
		return nil, err
	}
	occurred, err := requireDay("occurred_on", msg.GetOccurredOn(), h.today(hh), hh.loc)
	if err != nil {
		return nil, err
	}

	before, err := h.affectedBudgets(ctx, c, hh, categoryID, occurred)
	if err != nil {
		return nil, err
	}

	row, err := h.q.CreateTransaction(ctx, db.CreateTransactionParams{
		FamilyID: c.familyID, Type: txType, AccountID: accountID, CategoryID: categoryID,
		AmountMinor: amount, CurrencyCode: account.CurrencyCode,
		Note: trimmed(msg.GetNote()), Merchant: trimmed(msg.GetMerchant()),
		OccurredOn: pgDate(occurred), MemberID: memberID, CreatedByUserID: c.userID,
		TemplateID: templateID,
	})
	if err != nil {
		return nil, h.internal(ctx, err, "create transaction")
	}

	view, err := h.attachGroup(ctx, c, row)
	if err != nil {
		return nil, err
	}
	after, err := h.affectedBudgets(ctx, c, hh, categoryID, occurred)
	if err != nil {
		return nil, err
	}
	h.announceTransactionCreated(ctx, c, view)
	h.announceBudgetChanges(ctx, c, before, after, pgconv.UUIDString(row.ID),
		account.Visibility != visibilityShared)

	resp := &financev1.CreateTransactionResponse{
		Transaction:     toProtoTransaction(view),
		AffectedBudgets: after.visible,
	}

	// Store idempotency key if provided
	if idempotencyKey != "" {
		requestHash, err := computeRequestHash(msg)
		if err != nil {
			return nil, h.internal(ctx, err, "compute request hash")
		}
		responseBody, err := proto.Marshal(resp)
		if err != nil {
			return nil, h.internal(ctx, err, "marshal response")
		}
		if err := h.q.SetIdempotencyKey(ctx, db.SetIdempotencyKeyParams{
			FamilyID:     c.familyID,
			Key:          idempotencyKey,
			Operation:    "CreateTransaction",
			RequestHash:  requestHash,
			ResponseBody: responseBody,
		}); err != nil {
			return nil, h.internal(ctx, err, "store idempotency key")
		}
	}

	return connect.NewResponse(resp), nil
}

func (h *Handler) announceTransactionCreated(ctx context.Context, c caller, v transactionView) {
	h.publish(ctx, subjectTransactionCreated, &financev1.TransactionCreatedEvent{
		FamilyId:      c.family,
		TransactionId: pgconv.UUIDString(v.row.ID),
		MemberId:      pgconv.UUIDString(v.row.MemberID),
		AccountId:     pgconv.UUIDString(v.row.AccountID),
		CategoryId:    pgconv.UUIDString(v.row.CategoryID),
		GroupId:       pgconv.UUIDString(v.groupID),
		Type:          txTypeToProto(v.row.Type),
		Amount:        money(v.row.AmountMinor, v.row.CurrencyCode),
		OccurredOn:    pgconv.DateString(v.row.OccurredOn),
		TemplateId:    pgconv.UUIDString(v.row.TemplateID),
		ActorUserId:   c.user,
		OccurredAt:    h.timestamp(),
	})
}

func (h *Handler) attachGroup(ctx context.Context, c caller, row db.Transaction) (transactionView, error) {
	v := transactionView{row: row}
	if !row.CategoryID.Valid {
		return v, nil
	}
	cat, err := h.q.GetCategory(ctx, db.GetCategoryParams{ID: row.CategoryID, FamilyID: c.familyID})
	if errors.Is(err, pgx.ErrNoRows) {
		return v, nil
	}
	if err != nil {
		return transactionView{}, h.internal(ctx, err, "get category")
	}
	v.groupID = cat.GroupID
	return v, nil
}

func (h *Handler) GetTransaction(
	ctx context.Context, req *connect.Request[financev1.GetTransactionRequest],
) (*connect.Response[financev1.GetTransactionResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	id, err := requireUUID("transaction_id", req.Msg.GetTransactionId())
	if err != nil {
		return nil, err
	}
	row, err := h.q.GetVisibleTransaction(ctx, db.GetVisibleTransactionParams{
		ID: id, FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("transaction")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get transaction")
	}
	return connect.NewResponse(&financev1.GetTransactionResponse{
		Transaction: toProtoTransaction(viewFromGetTx(row)),
	}), nil
}

func (h *Handler) UpdateTransaction(
	ctx context.Context, req *connect.Request[financev1.UpdateTransactionRequest],
) (*connect.Response[financev1.UpdateTransactionResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg
	id, err := requireUUID("transaction_id", msg.GetTransactionId())
	if err != nil {
		return nil, err
	}

	// Check idempotency key if provided
	idempotencyKey := msg.GetIdempotencyKey()
	if idempotencyKey != "" {
		// Compute request hash (excluding idempotency_key field)
		requestHash, err := computeUpdateRequestHash(msg)
		if err != nil {
			return nil, h.internal(ctx, err, "compute request hash")
		}

		// Check if we have a cached response for this key with hash verification
		cachedResult, err := h.q.GetIdempotencyKeyWithHash(ctx, db.GetIdempotencyKeyWithHashParams{
			FamilyID: c.familyID,
			Key:      idempotencyKey,
		})
		if err == nil {
			// Key exists, verify request hash matches
			if cachedResult.RequestHash == requestHash && cachedResult.Operation == "UpdateTransaction" {
				var cachedResp financev1.UpdateTransactionResponse
				if err := proto.Unmarshal(cachedResult.ResponseBody, &cachedResp); err == nil {
					// Return cached response
					return connect.NewResponse(&cachedResp), nil
				}
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, h.internal(ctx, err, "get idempotency key")
		}
	}

	existing, err := h.q.GetVisibleTransaction(ctx, db.GetVisibleTransactionParams{
		ID: id, FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("transaction")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get transaction")
	}
	if existing.Type == kindTransfer {
		return nil, connect.NewError(connect.CodeFailedPrecondition,
			errors.New("a transfer cannot be edited; delete it and create a new one"))
	}

	params := db.UpdateTransactionParams{ID: id, FamilyID: c.familyID}
	currency := existing.CurrencyCode
	if msg.Type != nil {
		newType := txTypeFromProto(msg.GetType())
		if newType == kindTransfer {
			return nil, invalid("a transaction cannot be turned into a transfer")
		}
		params.Type = &newType
	}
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
		if account.CurrencyCode != currency && msg.Amount == nil {
			return nil, invalid(
				"this account is in %s: send the amount in %s as well",
				account.CurrencyCode, account.CurrencyCode)
		}
		params.CurrencyCode = &account.CurrencyCode
		currency = account.CurrencyCode
	}
	if msg.CategoryId == nil && params.Type != nil {
		if err := h.checkCategoryKind(ctx, c, existing.CategoryID, *params.Type); err != nil {
			return nil, err
		}
	}
	if msg.CategoryId != nil {
		categoryID, err := optionalUUID("category_id", msg.GetCategoryId())
		if err != nil {
			return nil, err
		}
		kind := existing.Type
		if params.Type != nil {
			kind = *params.Type
		}
		if err := h.checkCategoryKind(ctx, c, categoryID, kind); err != nil {
			return nil, err
		}
		params.CategoryID = categoryID
	}
	if msg.Amount != nil {
		amount, err := checkAmount(msg.GetAmount())
		if err != nil {
			return nil, err
		}
		if amount == 0 {
			return nil, invalid("amount must be greater than zero")
		}
		if err := checkMoneyCurrency(msg.GetAmount(), currency); err != nil {
			return nil, err
		}
		params.AmountMinor = &amount
	}
	if msg.Note != nil {
		note := trimmed(msg.GetNote())
		if err := checkText("note", note, maxNoteRunes); err != nil {
			return nil, err
		}
		params.Note = &note
	}
	if msg.Merchant != nil {
		merchant := trimmed(msg.GetMerchant())
		if err := checkText("merchant", merchant, maxMerchantRunes); err != nil {
			return nil, err
		}
		params.Merchant = &merchant
	}
	if msg.OccurredOn != nil {
		day, ok := parseDay(trimmed(msg.GetOccurredOn()), hh.loc)
		if !ok {
			return nil, invalid("occurred_on must be a date as YYYY-MM-DD")
		}
		params.OccurredOn = pgDate(day)
	}
	if msg.MemberId != nil {
		memberID, err := requireUUID("member_id", msg.GetMemberId())
		if err != nil {
			return nil, err
		}
		params.MemberID = memberID
	}

	beforeOld, err := h.affectedBudgets(ctx, c, hh, existing.CategoryID, existing.OccurredOn.Time)
	if err != nil {
		return nil, err
	}
	newCategory := existing.CategoryID
	if params.CategoryID.Valid || msg.CategoryId != nil {
		newCategory = params.CategoryID
	}
	beforeNew, err := h.affectedBudgets(ctx, c, hh, newCategory, occurredOnOf(params, existing))
	if err != nil {
		return nil, err
	}

	row, err := h.q.UpdateTransaction(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("transaction")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "update transaction")
	}

	view, err := h.attachGroup(ctx, c, row)
	if err != nil {
		return nil, err
	}
	afterOld, err := h.affectedBudgets(ctx, c, hh, existing.CategoryID, existing.OccurredOn.Time)
	if err != nil {
		return nil, err
	}
	after, err := h.affectedBudgets(ctx, c, hh, row.CategoryID, row.OccurredOn.Time)
	if err != nil {
		return nil, err
	}

	h.publish(ctx, subjectTransactionUpdated, &financev1.TransactionUpdatedEvent{
		FamilyId:           c.family,
		TransactionId:      pgconv.UUIDString(row.ID),
		PreviousAmount:     money(existing.AmountMinor, existing.CurrencyCode),
		PreviousCategoryId: pgconv.UUIDString(existing.CategoryID),
		PreviousMemberId:   pgconv.UUIDString(existing.MemberID),
		PreviousOccurredOn: pgconv.DateString(existing.OccurredOn),
		Amount:             money(row.AmountMinor, row.CurrencyCode),
		CategoryId:         pgconv.UUIDString(row.CategoryID),
		MemberId:           pgconv.UUIDString(row.MemberID),
		OccurredOn:         pgconv.DateString(row.OccurredOn),
		ActorUserId:        c.user,
		OccurredAt:         h.timestamp(),
	})
	private := h.onPrivateAccount(ctx, c, row.AccountID)
	announced := map[string]bool{}
	h.announceBudgetTransitions(ctx, c, beforeOld, afterOld, pgconv.UUIDString(row.ID), private, announced)
	h.announceBudgetTransitions(ctx, c, beforeNew, after, pgconv.UUIDString(row.ID), private, announced)

	resp := &financev1.UpdateTransactionResponse{
		Transaction:     toProtoTransaction(view),
		AffectedBudgets: after.visible,
	}

	// Store idempotency key if provided
	if idempotencyKey != "" {
		h.storeUpdateTransactionIdempotency(ctx, c, msg, resp, idempotencyKey)
	}

	return connect.NewResponse(resp), nil
}

func (h *Handler) storeUpdateTransactionIdempotency(
	ctx context.Context, c caller, msg *financev1.UpdateTransactionRequest, resp *financev1.UpdateTransactionResponse, key string,
) {
	if key == "" {
		return
	}
	requestHash, err := computeUpdateRequestHash(msg)
	if err != nil {
		return
	}
	responseBody, err := proto.Marshal(resp)
	if err != nil {
		return
	}
	_ = h.q.SetIdempotencyKey(ctx, db.SetIdempotencyKeyParams{
		FamilyID:     c.familyID,
		Key:          key,
		Operation:    "UpdateTransaction",
		RequestHash:  requestHash,
		ResponseBody: responseBody,
	})
}

func occurredOnOf(params db.UpdateTransactionParams, existing db.GetVisibleTransactionRow) time.Time {
	if params.OccurredOn.Valid {
		return params.OccurredOn.Time
	}
	return existing.OccurredOn.Time
}

func (h *Handler) DeleteTransaction(
	ctx context.Context, req *connect.Request[financev1.DeleteTransactionRequest],
) (*connect.Response[financev1.DeleteTransactionResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	id, err := requireUUID("transaction_id", req.Msg.GetTransactionId())
	if err != nil {
		return nil, err
	}

	existing, err := h.q.GetVisibleTransaction(ctx, db.GetVisibleTransactionParams{
		ID: id, FamilyID: c.familyID, ViewerMemberID: c.memberID(),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, notFound("transaction")
	}
	if err != nil {
		return nil, h.internal(ctx, err, "get transaction")
	}

	idempotencyKey := req.Msg.GetIdempotencyKey()
	if idempotencyKey != "" {
		// Compute request hash (excluding idempotency_key field)
		requestHash, err := computeDeleteRequestHash(req.Msg)
		if err != nil {
			return nil, h.internal(ctx, err, "compute request hash")
		}

		// Check if we have a cached response for this key with hash verification
		cachedResult, err := h.q.GetIdempotencyKeyWithHash(ctx, db.GetIdempotencyKeyWithHashParams{
			FamilyID: c.familyID,
			Key:      idempotencyKey,
		})
		if err == nil {
			// Key exists, verify request hash matches
			if cachedResult.RequestHash == requestHash && cachedResult.Operation == "DeleteTransaction" {
				var cachedResp financev1.DeleteTransactionResponse
				if err := proto.Unmarshal(cachedResult.ResponseBody, &cachedResp); err == nil {
					// Return cached response
					return connect.NewResponse(&cachedResp), nil
				}
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, h.internal(ctx, err, "get idempotency key")
		}
	}

	before, err := h.affectedBudgets(ctx, c, hh, existing.CategoryID, existing.OccurredOn.Time)
	if err != nil {
		return nil, err
	}
	rows, err := h.q.DeleteTransaction(ctx, db.DeleteTransactionParams{ID: id, FamilyID: c.familyID})
	if err != nil {
		return nil, h.internal(ctx, err, "delete transaction")
	}
	if rows == 0 {
		return nil, notFound("transaction")
	}
	after, err := h.affectedBudgets(ctx, c, hh, existing.CategoryID, existing.OccurredOn.Time)
	if err != nil {
		return nil, err
	}

	h.publish(ctx, subjectTransactionDeleted, &financev1.TransactionDeletedEvent{
		FamilyId:      c.family,
		TransactionId: pgconv.UUIDString(existing.ID),
		AccountId:     pgconv.UUIDString(existing.AccountID),
		CategoryId:    pgconv.UUIDString(existing.CategoryID),
		Amount:        money(existing.AmountMinor, existing.CurrencyCode),
		OccurredOn:    pgconv.DateString(existing.OccurredOn),
		ActorUserId:   c.user,
		OccurredAt:    h.timestamp(),
	})
	h.announceBudgetChanges(ctx, c, before, after, pgconv.UUIDString(existing.ID),
		h.onPrivateAccount(ctx, c, existing.AccountID))

	resp := &financev1.DeleteTransactionResponse{AffectedBudgets: after.visible}

	// Store idempotency key if provided
	if idempotencyKey != "" {
		h.storeDeleteTransactionIdempotency(ctx, c, req.Msg, resp, idempotencyKey)
	}

	return connect.NewResponse(resp), nil
}

func (h *Handler) storeDeleteTransactionIdempotency(
	ctx context.Context, c caller, msg *financev1.DeleteTransactionRequest, resp *financev1.DeleteTransactionResponse, key string,
) {
	if key == "" {
		return
	}
	requestHash, err := computeDeleteRequestHash(msg)
	if err != nil {
		return
	}
	responseBody, err := proto.Marshal(resp)
	if err != nil {
		return
	}
	_ = h.q.SetIdempotencyKey(ctx, db.SetIdempotencyKeyParams{
		FamilyID:     c.familyID,
		Key:          key,
		Operation:    "DeleteTransaction",
		RequestHash:  requestHash,
		ResponseBody: responseBody,
	})
}

func (h *Handler) ListTransactions(
	ctx context.Context, req *connect.Request[financev1.ListTransactionsRequest],
) (*connect.Response[financev1.ListTransactionsResponse], error) {
	c, err := h.caller(ctx)
	if err != nil {
		return nil, err
	}
	hh, err := h.household(ctx, c)
	if err != nil {
		return nil, err
	}
	msg := req.Msg
	window, err := h.window(msg.GetPeriod(), hh)
	if err != nil {
		return nil, err
	}

	filters, err := h.scopeFilters(msg.GetScope(), msg.GetMemberIds(), msg.GetAccountIds())
	if err != nil {
		return nil, err
	}
	categoryIDs, err := uuidList("category_ids", msg.GetCategoryIds())
	if err != nil {
		return nil, err
	}
	groupIDs, err := uuidList("group_ids", msg.GetGroupIds())
	if err != nil {
		return nil, err
	}
	if err := checkText("query", msg.GetQuery(), maxNameRunes); err != nil {
		return nil, err
	}

	params := db.ListVisibleTransactionsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
		FromDate: pgDate(window.from), ToDate: pgDate(window.to),
		Kind:      kindFilter(msg.GetKind()),
		MemberIds: filters.members, AccountIds: filters.accounts,
		CategoryIds: categoryIDs, GroupIds: groupIDs,
		PageSize:         pageSize(msg.GetPageSize()),
		IncludeTransfers: msg.GetKind() == financev1.TransactionKind_TRANSACTION_KIND_UNSPECIFIED,
	}
	if q := trimmed(msg.GetQuery()); q != "" {
		params.Query = &q
	}
	if cursor := trimmed(msg.GetCursor()); cursor != "" {
		date, id, err := decodeCursor(cursor, hh.loc)
		if err != nil {
			return nil, err
		}
		params.CursorDate = pgDate(date)
		params.CursorID = id
	}

	rows, err := h.q.ListVisibleTransactions(ctx, params)
	if err != nil {
		return nil, h.internal(ctx, err, "list transactions")
	}

	totalParams := db.SumVisibleTransactionsParams{
		FamilyID: c.familyID, ViewerMemberID: c.memberID(),
		FromDate: pgDate(window.from), ToDate: pgDate(window.to),
		CurrencyCode: hh.currency(), Kind: kindFilter(msg.GetKind()),
		MemberIds: filters.members, AccountIds: filters.accounts, CategoryIds: categoryIDs,
		GroupIds: groupIDs, Query: params.Query,
	}
	total, err := h.q.SumVisibleTransactions(ctx, totalParams)
	if err != nil {
		return nil, h.internal(ctx, err, "sum transactions")
	}

	out := &financev1.ListTransactionsResponse{
		Days:        daySections(rows, hh.currency(), totalParams.Kind == nil),
		PeriodTotal: money(total.TotalMinor, hh.currency()),
	}
	if int32(len(rows)) == params.PageSize && len(rows) > 0 {
		last := rows[len(rows)-1]
		out.NextCursor = encodeCursor(pgconv.DateString(last.OccurredOn), pgconv.UUIDString(last.ID))
	}
	return connect.NewResponse(out), nil
}

func daySections(
	rows []db.ListVisibleTransactionsRow, currency string, netIncome bool,
) []*financev1.DaySection {
	var out []*financev1.DaySection
	var current *financev1.DaySection
	var dayTotal int64

	flush := func() {
		if current != nil {
			current.DayTotal = money(dayTotal, currency)
			out = append(out, current)
		}
	}
	for _, r := range rows {
		date := pgconv.DateString(r.OccurredOn)
		if current == nil || current.GetDate() != date {
			flush()
			dayTotal = 0
			current = &financev1.DaySection{
				Date:         date,
				WeekdayLabel: r.OccurredOn.Time.Weekday().String(),
			}
		}
		if r.Type != kindTransfer && r.CurrencyCode == currency {
			if netIncome && r.Type == kindIncome {
				dayTotal -= r.AmountMinor
			} else {
				dayTotal += r.AmountMinor
			}
		}
		current.Transactions = append(current.Transactions, toProtoTransaction(viewFromTxRow(r)))
	}
	flush()
	return out
}

type scopeFilter struct {
	members  []pgtype.UUID
	accounts []pgtype.UUID
}

func (h *Handler) scopeFilters(scope *financev1.Scope, memberIDs, accountIDs []string) (scopeFilter, error) {
	if err := checkBatch("member_ids", memberIDs); err != nil {
		return scopeFilter{}, err
	}
	if err := checkBatch("account_ids", accountIDs); err != nil {
		return scopeFilter{}, err
	}
	members, err := uuidList("member_ids", memberIDs)
	if err != nil {
		return scopeFilter{}, err
	}
	accounts, err := uuidList("account_ids", accountIDs)
	if err != nil {
		return scopeFilter{}, err
	}

	switch scope.GetKind() {
	case financev1.ScopeKind_SCOPE_KIND_MEMBER:
		id, err := requireUUID("scope.member_id", scope.GetMemberId())
		if err != nil {
			return scopeFilter{}, err
		}
		members = append(members, id)
	case financev1.ScopeKind_SCOPE_KIND_ACCOUNT:
		id, err := requireUUID("scope.account_id", scope.GetAccountId())
		if err != nil {
			return scopeFilter{}, err
		}
		accounts = append(accounts, id)
	}
	return scopeFilter{members: members, accounts: accounts}, nil
}

func encodeCursor(date, id string) string { return date + "|" + id }

func decodeCursor(cursor string, loc *time.Location) (time.Time, pgtype.UUID, error) {
	date, id, ok := strings.Cut(cursor, "|")
	if !ok {
		return time.Time{}, pgtype.UUID{}, invalid("cursor is malformed")
	}
	day, parsed := parseDay(date, loc)
	if !parsed {
		return time.Time{}, pgtype.UUID{}, invalid("cursor is malformed")
	}
	u, err := pgconv.UUID(id)
	if err != nil {
		return time.Time{}, pgtype.UUID{}, invalid("cursor is malformed")
	}
	return day, u, nil
}

func (h *Handler) checkCategoryKind(
	ctx context.Context, c caller, categoryID pgtype.UUID, txType string,
) error {
	if !categoryID.Valid {
		return nil
	}
	cat, err := h.q.GetCategory(ctx, db.GetCategoryParams{ID: categoryID, FamilyID: c.familyID})
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound("category")
	}
	if err != nil {
		return h.internal(ctx, err, "get category")
	}
	if cat.Kind != txType {
		return invalid("category %q is an %s category", cat.Name, cat.Kind)
	}
	return nil
}

func computeRequestHash(msg *financev1.CreateTransactionRequest) (string, error) {
	// Create a copy without the idempotency_key field for hashing
	msgCopy := proto.Clone(msg).(*financev1.CreateTransactionRequest)
	msgCopy.IdempotencyKey = ""
	data, err := proto.Marshal(msgCopy)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:]), nil
}

func computeUpdateRequestHash(msg *financev1.UpdateTransactionRequest) (string, error) {
	// Create a copy without the idempotency_key field for hashing
	msgCopy := proto.Clone(msg).(*financev1.UpdateTransactionRequest)
	msgCopy.IdempotencyKey = ""
	data, err := proto.Marshal(msgCopy)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:]), nil
}

func computeDeleteRequestHash(msg *financev1.DeleteTransactionRequest) (string, error) {
	// Create a copy without the idempotency_key field for hashing
	msgCopy := proto.Clone(msg).(*financev1.DeleteTransactionRequest)
	msgCopy.IdempotencyKey = ""
	data, err := proto.Marshal(msgCopy)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:]), nil
}
