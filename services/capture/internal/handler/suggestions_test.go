package handler

import (
	"context"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

const (
	testSuggestionAID  = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
	testSuggestionBID  = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
	testTransactionAID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
	testTransactionBID = "ffffffff-ffff-4fff-8fff-ffffffffffff"
	testAccountAID     = "11111111-1111-4111-8111-111111111112"
	testAccountBID     = "11111111-1111-4111-8111-111111111113"
	testCategoryAID    = "11111111-1111-4111-8111-111111111114"
	testCategoryBID    = "11111111-1111-4111-8111-111111111115"
)

type suggestionQuerier struct {
	*fakeQuerier
	owner                   string
	suggestions             map[string]db.Suggestion
	listRows                []db.Suggestion
	listParams              db.ListSuggestionsParams
	pendingCount            int32
	countParams             db.CountPendingSuggestionsParams
	prefillRules            map[string]db.PrefillRule
	statusWrites            []db.UpdateSuggestionStatusParams
	accountWrites           []db.UpdateSuggestionAccountCategoryParams
	prefillInserts          []db.InsertPrefillRuleParams
	prefillUpdates          []db.UpdatePrefillRuleParams
	concurrentStatus        string
	concurrentTransactionID pgtype.UUID
}

func newSuggestionQuerier(owner string, rows ...db.Suggestion) *suggestionQuerier {
	q := &suggestionQuerier{
		fakeQuerier:  newFakeQuerier(),
		owner:        owner,
		suggestions:  make(map[string]db.Suggestion),
		prefillRules: make(map[string]db.PrefillRule),
	}
	for _, row := range rows {
		q.suggestions[pgconv.UUIDString(row.ID)] = row
	}
	return q
}

func (q *suggestionQuerier) GetSuggestion(_ context.Context, arg db.GetSuggestionParams) (db.Suggestion, error) {
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	row, ok := q.suggestions[pgconv.UUIDString(arg.ID)]
	if !ok || row.FamilyID != arg.FamilyID || row.UserID != arg.UserID {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	return row, nil
}

func (q *suggestionQuerier) ListSuggestions(_ context.Context, arg db.ListSuggestionsParams) ([]db.Suggestion, error) {
	q.listParams = arg
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return []db.Suggestion{}, nil
	}
	return append([]db.Suggestion(nil), q.listRows...), nil
}

func (q *suggestionQuerier) CountPendingSuggestions(_ context.Context, arg db.CountPendingSuggestionsParams) (int32, error) {
	q.countParams = arg
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return 0, nil
	}
	return q.pendingCount, nil
}

func (q *suggestionQuerier) UpdateSuggestionStatus(_ context.Context, arg db.UpdateSuggestionStatusParams) (db.Suggestion, error) {
	q.statusWrites = append(q.statusWrites, arg)
	row, ok := q.suggestions[pgconv.UUIDString(arg.ID)]
	if !ok || row.FamilyID != arg.FamilyID || row.UserID != arg.UserID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	if q.concurrentStatus != "" {
		row.Status = q.concurrentStatus
		row.FinanceTransactionID = q.concurrentTransactionID
		q.suggestions[pgconv.UUIDString(arg.ID)] = row
		q.concurrentStatus = ""
		return db.Suggestion{}, pgx.ErrNoRows
	}
	if row.Status != "pending" {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	row.Status = arg.Status
	row.DecidedAt = arg.DecidedAt
	row.FinanceTransactionID = arg.FinanceTransactionID
	q.suggestions[pgconv.UUIDString(arg.ID)] = row
	return row, nil
}

func (q *suggestionQuerier) UpdateSuggestionAccountCategory(_ context.Context, arg db.UpdateSuggestionAccountCategoryParams) (db.Suggestion, error) {
	q.accountWrites = append(q.accountWrites, arg)
	row, ok := q.suggestions[pgconv.UUIDString(arg.ID)]
	if !ok || row.FamilyID != arg.FamilyID || row.UserID != arg.UserID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	row.SuggestedAccountID = arg.SuggestedAccountID
	row.SuggestedCategoryID = arg.SuggestedCategoryID
	q.suggestions[pgconv.UUIDString(arg.ID)] = row
	return row, nil
}

func (q *suggestionQuerier) GetPrefillRule(_ context.Context, arg db.GetPrefillRuleParams) (db.PrefillRule, error) {
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.PrefillRule{}, pgx.ErrNoRows
	}
	rule, ok := q.prefillRules[prefillKey(arg.FamilyID, arg.UserID, arg.MatchKind, arg.MatchValue)]
	if !ok {
		return db.PrefillRule{}, pgx.ErrNoRows
	}
	return rule, nil
}

func (q *suggestionQuerier) InsertPrefillRule(_ context.Context, arg db.InsertPrefillRuleParams) (db.PrefillRule, error) {
	q.prefillInserts = append(q.prefillInserts, arg)
	key := prefillKey(arg.FamilyID, arg.UserID, arg.MatchKind, arg.MatchValue)
	if _, ok := q.prefillRules[key]; ok {
		return db.PrefillRule{}, pgx.ErrNoRows
	}
	rule := db.PrefillRule{
		FamilyID: arg.FamilyID, UserID: arg.UserID, MatchKind: arg.MatchKind, MatchValue: arg.MatchValue,
		AccountID: arg.AccountID, CategoryID: arg.CategoryID,
	}
	q.prefillRules[key] = rule
	return rule, nil
}

func (q *suggestionQuerier) UpdatePrefillRule(_ context.Context, arg db.UpdatePrefillRuleParams) (db.PrefillRule, error) {
	q.prefillUpdates = append(q.prefillUpdates, arg)
	key := prefillKey(arg.FamilyID, arg.UserID, arg.MatchKind, arg.MatchValue)
	rule, ok := q.prefillRules[key]
	if !ok {
		return db.PrefillRule{}, pgx.ErrNoRows
	}
	rule.AccountID = arg.AccountID
	rule.CategoryID = arg.CategoryID
	q.prefillRules[key] = rule
	return rule, nil
}

func prefillKey(familyID, userID pgtype.UUID, kind, value string) string {
	return pgconv.UUIDString(familyID) + "/" + pgconv.UUIDString(userID) + "/" + kind + "/" + value
}

type suggestionTransaction struct {
	q     db.Querier
	calls int
}

func (tx *suggestionTransaction) InTx(_ context.Context, fn func(db.Querier) error) error {
	tx.calls++
	return fn(tx.q)
}

func suggestionFixture(id, userID, status string, occurredAt time.Time) db.Suggestion {
	return db.Suggestion{
		ID: pgconv.MustUUID(id), FamilyID: pgconv.MustUUID(testFamilyID), UserID: pgconv.MustUUID(userID),
		NotificationID: pgconv.MustUUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab"), Status: status,
		AmountMinor: 1250, CurrencyCode: "UAH", Direction: "debit", Merchant: "Market", CardHint: "1234",
		OccurredAt: pgconv.TimestampFrom(occurredAt), SuggestedAccountID: pgconv.MustUUID(testAccountAID),
		SuggestedCategoryID: pgconv.MustUUID(testCategoryAID), CreatedAt: pgconv.TimestampFrom(occurredAt), UpdatedAt: pgconv.TimestampFrom(occurredAt),
	}
}

func suggestionHandler(q *suggestionQuerier) (*Handler, *suggestionTransaction) {
	tx := &suggestionTransaction{q: q}
	return New(Options{Queries: q, Tx: tx}), tx
}

func TestListSuggestionsMapsStatusScopesMemberAndPreservesOrder(t *testing.T) {
	newestAt := time.Date(2026, 3, 4, 5, 6, 7, 123456000, time.UTC)
	olderAt := newestAt.Add(-time.Second)
	newest := suggestionFixture(testSuggestionAID, testMemberAID, "pending", newestAt)
	older := suggestionFixture(testSuggestionBID, testMemberAID, "pending", olderAt)
	q := newSuggestionQuerier(testMemberAID)
	q.listRows = []db.Suggestion{newest, older}
	q.pendingCount = 7
	h, _ := suggestionHandler(q)
	cursorAt := time.Date(2026, 3, 3, 1, 2, 3, 456789000, time.UTC)
	cursorID := pgconv.MustUUID(testSuggestionBID)
	cursor := encodeCursor(cursorAt, cursorID)

	resp, err := h.ListSuggestions(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListSuggestionsRequest{
		Status: capturev1.SuggestionStatus_SUGGESTION_STATUS_PENDING, PageSize: 2, Cursor: cursor,
	}))
	if err != nil {
		t.Fatalf("ListSuggestions: %v", err)
	}
	if q.listParams.Status != "pending" || q.listParams.PageSize != 2 {
		t.Fatalf("list params = %+v", q.listParams)
	}
	if !q.listParams.CursorOccurredAt.Valid || !q.listParams.CursorOccurredAt.Time.Equal(cursorAt) || q.listParams.CursorID != cursorID {
		t.Fatalf("cursor params = %+v / %v", q.listParams.CursorOccurredAt, q.listParams.CursorID)
	}
	if len(resp.Msg.Suggestions) != 2 || resp.Msg.Suggestions[0].Id != testSuggestionAID || resp.Msg.Suggestions[1].Id != testSuggestionBID {
		t.Fatalf("suggestions order = %+v", resp.Msg.Suggestions)
	}
	if resp.Msg.PendingCount != 7 {
		t.Fatalf("pending count = %d, want 7", resp.Msg.PendingCount)
	}
	if resp.Msg.NextCursor == "" || resp.Msg.NextCursor == cursorAt.Format(time.RFC3339Nano)+":"+testSuggestionBID {
		t.Fatalf("next cursor is empty or not opaque: %q", resp.Msg.NextCursor)
	}
	decodedAt, decodedID, err := decodeCursor(resp.Msg.NextCursor)
	if err != nil || !decodedAt.Equal(olderAt) || decodedID != older.ID {
		t.Fatalf("next cursor decoded as %v %v, err %v", decodedAt, decodedID, err)
	}

	q.listRows = nil
	otherMemberResp, err := h.ListSuggestions(settingsContext(testMemberBID), connect.NewRequest(&capturev1.ListSuggestionsRequest{}))
	if err != nil {
		t.Fatalf("ListSuggestions for another member: %v", err)
	}
	if len(otherMemberResp.Msg.Suggestions) != 0 || otherMemberResp.Msg.PendingCount != 0 {
		t.Fatalf("other member saw suggestions or pending count: %+v", otherMemberResp.Msg)
	}
	if pgconv.UUIDString(q.listParams.UserID) != testMemberBID || pgconv.UUIDString(q.countParams.UserID) != testMemberBID {
		t.Fatalf("member scope was not applied: list=%s count=%s", pgconv.UUIDString(q.listParams.UserID), pgconv.UUIDString(q.countParams.UserID))
	}
}

func TestListSuggestionsUnspecifiedStatusAndPageSizeBounds(t *testing.T) {
	q := newSuggestionQuerier(testMemberAID)
	q.pendingCount = 7
	h, _ := suggestionHandler(q)
	for _, tc := range []struct {
		name     string
		status   capturev1.SuggestionStatus
		pageSize int32
		want     string
		wantSize int32
	}{
		{name: "unspecified includes every status", status: capturev1.SuggestionStatus_SUGGESTION_STATUS_UNSPECIFIED, pageSize: 0, want: "", wantSize: 20},
		{name: "confirmed", status: capturev1.SuggestionStatus_SUGGESTION_STATUS_CONFIRMED, pageSize: 200, want: "confirmed", wantSize: 100},
		{name: "dismissed", status: capturev1.SuggestionStatus_SUGGESTION_STATUS_DISMISSED, pageSize: -2, want: "dismissed", wantSize: 20},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp, err := h.ListSuggestions(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListSuggestionsRequest{Status: tc.status, PageSize: tc.pageSize}))
			if err != nil {
				t.Fatalf("ListSuggestions: %v", err)
			}
			if resp.Msg.PendingCount != 7 {
				t.Fatalf("pending count with %q filter = %d, want 7", tc.want, resp.Msg.PendingCount)
			}
			if q.listParams.Status != tc.want || q.listParams.PageSize != tc.wantSize {
				t.Fatalf("params = %+v, want status %q page size %d", q.listParams, tc.want, tc.wantSize)
			}
		})
	}
	_, err := h.ListSuggestions(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListSuggestionsRequest{Status: capturev1.SuggestionStatus(99)}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("invalid status code = %v, want InvalidArgument", connect.CodeOf(err))
	}
	_, err = h.ListSuggestions(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListSuggestionsRequest{Cursor: "bad-cursor"}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("invalid cursor code = %v, want InvalidArgument", connect.CodeOf(err))
	}
}

func TestConfirmAndDismissRequireSuggestionUUID(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	q := newSuggestionQuerier(testMemberAID, row)
	h, tx := suggestionHandler(q)
	for _, suggestionID := range []string{"", "not-a-uuid"} {
		t.Run("confirm/"+suggestionID, func(t *testing.T) {
			_, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
				SuggestionId: suggestionID, FinanceTransactionId: testTransactionAID,
			}))
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("error code = %v, want InvalidArgument", connect.CodeOf(err))
			}
		})
		t.Run("dismiss/"+suggestionID, func(t *testing.T) {
			_, err := h.DismissSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: suggestionID}))
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("error code = %v, want InvalidArgument", connect.CodeOf(err))
			}
		})
	}
	if tx.calls != 0 {
		t.Fatalf("transaction started %d times for invalid suggestion IDs", tx.calls)
	}
}

func TestConfirmSuggestionRequiresFinanceTransactionUUID(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	q := newSuggestionQuerier(testMemberAID, row)
	h, tx := suggestionHandler(q)
	for _, transactionID := range []string{"", "not-a-uuid"} {
		_, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
			SuggestionId: testSuggestionAID, FinanceTransactionId: transactionID,
		}))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("transaction %q error code = %v, want InvalidArgument", transactionID, connect.CodeOf(err))
		}
	}
	if tx.calls != 0 {
		t.Fatalf("transaction started %d times for invalid IDs", tx.calls)
	}
}

func TestConfirmSuggestionIsIdempotentForSameTransactionAndRejectsDifferentTransaction(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "confirmed", time.Now())
	row.FinanceTransactionID = pgconv.MustUUID(testTransactionAID)
	q := newSuggestionQuerier(testMemberAID, row)
	h, tx := suggestionHandler(q)

	resp, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
		SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID,
	}))
	if err != nil {
		t.Fatalf("same transaction retry: %v", err)
	}
	if resp.Msg.Suggestion.Status != capturev1.SuggestionStatus_SUGGESTION_STATUS_CONFIRMED || len(q.statusWrites) != 0 {
		t.Fatalf("same transaction retry was not a read-only idempotent success: %+v writes=%+v", resp.Msg.Suggestion, q.statusWrites)
	}
	_, err = h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
		SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionBID,
	}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("different transaction code = %v, want FailedPrecondition", connect.CodeOf(err))
	}
	if tx.calls != 2 {
		t.Fatalf("transaction calls = %d, want 2", tx.calls)
	}
}

func TestConfirmSuggestionLearnsRulesAndPreservesEmptyFields(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	q := newSuggestionQuerier(testMemberAID, row)
	cardKey := prefillKey(row.FamilyID, row.UserID, "card_hint", row.CardHint)
	q.prefillRules[cardKey] = db.PrefillRule{
		FamilyID: row.FamilyID, UserID: row.UserID, MatchKind: "card_hint", MatchValue: row.CardHint,
		AccountID: pgconv.MustUUID(testAccountAID), CategoryID: pgconv.MustUUID(testCategoryAID),
	}
	h, tx := suggestionHandler(q)
	resp, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
		SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID, CategoryId: testCategoryBID,
	}))
	if err != nil {
		t.Fatalf("ConfirmSuggestion: %v", err)
	}
	if tx.calls != 1 {
		t.Fatalf("transaction calls = %d, want 1", tx.calls)
	}
	if len(q.statusWrites) != 1 || len(q.accountWrites) != 1 {
		t.Fatalf("writes: status=%d account/category=%d", len(q.statusWrites), len(q.accountWrites))
	}
	if pgconv.UUIDString(q.accountWrites[0].SuggestedAccountID) != testAccountAID || pgconv.UUIDString(q.accountWrites[0].SuggestedCategoryID) != testCategoryBID {
		t.Fatalf("empty account field was not preserved: %+v", q.accountWrites[0])
	}
	if resp.Msg.Suggestion.SuggestedAccountId != testAccountAID || resp.Msg.Suggestion.SuggestedCategoryId != testCategoryBID {
		t.Fatalf("response account/category = %s / %s", resp.Msg.Suggestion.SuggestedAccountId, resp.Msg.Suggestion.SuggestedCategoryId)
	}
	cardRule := q.prefillRules[cardKey]
	if pgconv.UUIDString(cardRule.AccountID) != testAccountAID || pgconv.UUIDString(cardRule.CategoryID) != testCategoryBID {
		t.Fatalf("existing card rule fields = %+v", cardRule)
	}
	merchantRule := q.prefillRules[prefillKey(row.FamilyID, row.UserID, "merchant", row.Merchant)]
	if merchantRule.MatchValue != row.Merchant || merchantRule.AccountID.Valid || pgconv.UUIDString(merchantRule.CategoryID) != testCategoryBID {
		t.Fatalf("new merchant rule = %+v", merchantRule)
	}
}

func TestConfirmSuggestionPreservesCategoryWhenAccountIsUpdated(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	row.CardHint = "5678"
	row.Merchant = "Cafe"
	q := newSuggestionQuerier(testMemberAID, row)
	cardKey := prefillKey(row.FamilyID, row.UserID, "card_hint", row.CardHint)
	q.prefillRules[cardKey] = db.PrefillRule{
		FamilyID: row.FamilyID, UserID: row.UserID, MatchKind: "card_hint", MatchValue: row.CardHint,
		AccountID: pgconv.MustUUID(testAccountAID), CategoryID: pgconv.MustUUID(testCategoryAID),
	}
	h, _ := suggestionHandler(q)
	resp, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
		SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID, AccountId: testAccountBID,
	}))
	if err != nil {
		t.Fatalf("ConfirmSuggestion: %v", err)
	}
	cardRule := q.prefillRules[cardKey]
	if pgconv.UUIDString(cardRule.AccountID) != testAccountBID || pgconv.UUIDString(cardRule.CategoryID) != testCategoryAID {
		t.Fatalf("empty category field was not preserved: %+v", cardRule)
	}
	if resp.Msg.Suggestion.SuggestedAccountId != testAccountBID || resp.Msg.Suggestion.SuggestedCategoryId != testCategoryAID {
		t.Fatalf("response account/category = %s / %s", resp.Msg.Suggestion.SuggestedAccountId, resp.Msg.Suggestion.SuggestedCategoryId)
	}
}

func TestConfirmSuggestionSkipsLearningWhenBothFieldsAreEmpty(t *testing.T) {
	row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	q := newSuggestionQuerier(testMemberAID, row)
	h, _ := suggestionHandler(q)
	_, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
		SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID,
	}))
	if err != nil {
		t.Fatalf("ConfirmSuggestion: %v", err)
	}
	if len(q.prefillInserts) != 0 || len(q.prefillUpdates) != 0 || len(q.accountWrites) != 0 {
		t.Fatalf("empty fields still wrote learned/account data: inserts=%+v updates=%+v account=%+v", q.prefillInserts, q.prefillUpdates, q.accountWrites)
	}
	if len(q.prefillRules) != 0 {
		t.Fatalf("empty fields created rules: %+v", q.prefillRules)
	}
}

func TestConfirmAndDismissSuggestionAreMemberScopedAndTransitionPendingOnly(t *testing.T) {
	pending := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
	q := newSuggestionQuerier(testMemberAID, pending)
	h, _ := suggestionHandler(q)

	for _, call := range []struct {
		name string
		fn   func(context.Context) error
	}{
		{name: "confirm", fn: func(ctx context.Context) error {
			_, err := h.ConfirmSuggestion(ctx, connect.NewRequest(&capturev1.ConfirmSuggestionRequest{SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID}))
			return err
		}},
		{name: "dismiss", fn: func(ctx context.Context) error {
			_, err := h.DismissSuggestion(ctx, connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: testSuggestionAID}))
			return err
		}},
	} {
		t.Run(call.name+" other member", func(t *testing.T) {
			err := call.fn(settingsContext(testMemberBID))
			if connect.CodeOf(err) != connect.CodeNotFound {
				t.Fatalf("other member got error code %v, want NotFound", connect.CodeOf(err))
			}
		})
	}

	_, err := h.DismissSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: testSuggestionAID}))
	if err != nil {
		t.Fatalf("DismissSuggestion: %v", err)
	}
	if got := q.suggestions[testSuggestionAID].Status; got != "dismissed" {
		t.Fatalf("status = %q, want dismissed", got)
	}
	_, err = h.DismissSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: testSuggestionAID}))
	if err != nil {
		t.Fatalf("repeat dismiss should be idempotent: %v", err)
	}
	if len(q.statusWrites) != 1 {
		t.Fatalf("repeat dismiss attempted another state transition: %+v", q.statusWrites)
	}
	_, err = h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID}))
	if connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Fatalf("confirm dismissed code = %v, want FailedPrecondition", connect.CodeOf(err))
	}
}

func TestConfirmSuggestionHandlesLostCASTransition(t *testing.T) {
	for _, tc := range []struct {
		name             string
		concurrentStatus string
		concurrentID     string
		wantCode         connect.Code
		wantSuccess      bool
	}{
		{name: "same confirmation is idempotent", concurrentStatus: "confirmed", concurrentID: testTransactionAID, wantSuccess: true},
		{name: "different confirmation fails", concurrentStatus: "confirmed", concurrentID: testTransactionBID, wantCode: connect.CodeFailedPrecondition},
		{name: "dismissal wins", concurrentStatus: "dismissed", wantCode: connect.CodeFailedPrecondition},
	} {
		t.Run(tc.name, func(t *testing.T) {
			row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
			q := newSuggestionQuerier(testMemberAID, row)
			q.concurrentStatus = tc.concurrentStatus
			if tc.concurrentID != "" {
				q.concurrentTransactionID = pgconv.MustUUID(tc.concurrentID)
			}
			h, tx := suggestionHandler(q)
			resp, err := h.ConfirmSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ConfirmSuggestionRequest{
				SuggestionId: testSuggestionAID, FinanceTransactionId: testTransactionAID, CategoryId: testCategoryBID,
			}))
			if tc.wantSuccess {
				if err != nil {
					t.Fatalf("same transaction lost race: %v", err)
				}
				if resp.Msg.Suggestion.Status != capturev1.SuggestionStatus_SUGGESTION_STATUS_CONFIRMED || len(q.prefillInserts) != 0 || len(q.prefillUpdates) != 0 || len(q.accountWrites) != 0 {
					t.Fatalf("lost-race idempotent response/writes = %+v / %+v / %+v / %+v", resp.Msg.Suggestion, q.prefillInserts, q.prefillUpdates, q.accountWrites)
				}
				return
			}
			if connect.CodeOf(err) != tc.wantCode {
				t.Fatalf("error code = %v, want %v (err %v)", connect.CodeOf(err), tc.wantCode, err)
			}
			if len(q.prefillInserts) != 0 || len(q.prefillUpdates) != 0 || len(q.accountWrites) != 0 {
				t.Fatalf("lost transition still learned data: inserts=%+v updates=%+v account=%+v", q.prefillInserts, q.prefillUpdates, q.accountWrites)
			}
			if tx.calls != 1 {
				t.Fatalf("transaction calls = %d, want 1", tx.calls)
			}
		})
	}
}

func TestDismissSuggestionHandlesLostCASTransition(t *testing.T) {
	for _, tc := range []struct {
		name             string
		concurrentStatus string
		wantCode         connect.Code
		wantSuccess      bool
	}{
		{name: "dismissal won by concurrent request", concurrentStatus: "dismissed", wantSuccess: true},
		{name: "confirmation won", concurrentStatus: "confirmed", wantCode: connect.CodeFailedPrecondition},
	} {
		t.Run(tc.name, func(t *testing.T) {
			row := suggestionFixture(testSuggestionAID, testMemberAID, "pending", time.Now())
			q := newSuggestionQuerier(testMemberAID, row)
			q.concurrentStatus = tc.concurrentStatus
			h, _ := suggestionHandler(q)
			resp, err := h.DismissSuggestion(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DismissSuggestionRequest{SuggestionId: testSuggestionAID}))
			if tc.wantSuccess {
				if err != nil {
					t.Fatalf("lost-race dismiss retry: %v", err)
				}
				if resp.Msg.Suggestion.Status != capturev1.SuggestionStatus_SUGGESTION_STATUS_DISMISSED {
					t.Fatalf("status = %v, want dismissed", resp.Msg.Suggestion.Status)
				}
				return
			}
			if connect.CodeOf(err) != tc.wantCode {
				t.Fatalf("error code = %v, want %v (err %v)", connect.CodeOf(err), tc.wantCode, err)
			}
		})
	}
}

func TestSuggestionCursorRetainsTimestampPrecision(t *testing.T) {
	at := time.Date(2026, 3, 4, 5, 6, 7, 123456789, time.FixedZone("local", 2*60*60))
	id := pgconv.MustUUID(testSuggestionAID)
	cursor := encodeCursor(at, id)
	decoded, decodedID, err := decodeCursor(cursor)
	if err != nil {
		t.Fatalf("decodeCursor: %v", err)
	}
	if !decoded.Equal(at) || decoded.Nanosecond() != at.Nanosecond() || decodedID != id {
		t.Fatalf("decoded cursor = %s %v, want %s %v", decoded, decodedID, at, id)
	}
	for _, malformed := range []string{"not-base64", "MjAyNi0wMy0wNFQwNTowNjowN1o6"} {
		if _, _, err := decodeCursor(malformed); err == nil {
			t.Fatalf("decodeCursor accepted malformed opaque cursor %q", malformed)
		}
	}
}
