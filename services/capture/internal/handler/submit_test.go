package handler

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
	"github.com/nnc/family-manager/services/capture/internal/crypto"
)

type submitQuerier struct {
	*fakeQuerier
	rows         []db.CapturedNotification
	suggestions  map[string]db.Suggestion
	tombstones   map[string]bool
	keyLookups   int
	historyLists int
}

func newSubmitQuerier() *submitQuerier {
	q := &submitQuerier{fakeQuerier: newFakeQuerier(), suggestions: map[string]db.Suggestion{}, tombstones: map[string]bool{}}
	q.settings[settingsKey(pgconv.MustUUID(testFamilyID), pgconv.MustUUID(testMemberAID))] = db.CaptureSetting{Enabled: true, AllowedPackages: []string{"com.bank.mobile"}}
	return q
}

func submitKey(device, key string) string { return device + "/" + key }

func (q *submitQuerier) IsDeletedKey(_ context.Context, p db.IsDeletedKeyParams) (int32, error) {
	if q.tombstones[submitKey(p.DeviceID, p.NotificationKey)] {
		return 1, nil
	}
	return 0, pgx.ErrNoRows
}

func (q *submitQuerier) InsertCapturedNotification(_ context.Context, p db.InsertCapturedNotificationParams) (db.CapturedNotification, error) {
	for _, row := range q.rows {
		if row.FamilyID == p.FamilyID && row.UserID == p.UserID && row.DeviceID == p.DeviceID && row.NotificationKey == p.NotificationKey {
			return db.CapturedNotification{}, pgx.ErrNoRows
		}
	}
	row := db.CapturedNotification{ID: p.ID, FamilyID: p.FamilyID, UserID: p.UserID, DeviceID: p.DeviceID, NotificationKey: p.NotificationKey, PackageName: p.PackageName, TitleSealed: p.TitleSealed, TextSealed: p.TextSealed, PostedAt: p.PostedAt, ReceivedAt: pgconv.TimestampFrom(time.Now())}
	q.rows = append(q.rows, row)
	return row, nil
}

func (q *submitQuerier) ListCapturedNotifications(_ context.Context, p db.ListCapturedNotificationsParams) ([]db.CapturedNotification, error) {
	q.historyLists++
	var rows []db.CapturedNotification
	for _, row := range q.rows {
		if row.FamilyID == p.FamilyID && row.UserID == p.UserID {
			rows = append(rows, row)
		}
	}
	if p.CursorReceivedAt.Valid {
		for i, row := range rows {
			if row.ID == p.CursorID {
				rows = rows[i+1:]
				break
			}
		}
	}
	if len(rows) > int(p.PageSize) {
		rows = rows[:p.PageSize]
	}
	return rows, nil
}

func (q *submitQuerier) GetCapturedNotificationByKey(_ context.Context, p db.GetCapturedNotificationByKeyParams) (db.CapturedNotification, error) {
	q.keyLookups++
	for _, row := range q.rows {
		if row.FamilyID == p.FamilyID && row.UserID == p.UserID && row.DeviceID == p.DeviceID && row.NotificationKey == p.NotificationKey {
			return row, nil
		}
	}
	return db.CapturedNotification{}, pgx.ErrNoRows
}

func (q *submitQuerier) GetSuggestionByNotification(_ context.Context, p db.GetSuggestionByNotificationParams) (db.Suggestion, error) {
	row, ok := q.suggestions[pgconv.UUIDString(p.NotificationID)]
	if !ok {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	return row, nil
}

func (q *submitQuerier) FindPrefillRuleByCardHint(_ context.Context, _ db.FindPrefillRuleByCardHintParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, pgx.ErrNoRows
}

func (q *submitQuerier) FindPrefillRuleByMerchant(_ context.Context, _ db.FindPrefillRuleByMerchantParams) (db.PrefillRule, error) {
	return db.PrefillRule{}, pgx.ErrNoRows
}

func (q *submitQuerier) InsertSuggestion(_ context.Context, p db.InsertSuggestionParams) (db.Suggestion, error) {
	id := pgconv.MustUUID(testSuggestionAID)
	row := db.Suggestion{ID: id, FamilyID: p.FamilyID, UserID: p.UserID, NotificationID: p.NotificationID, Status: p.Status, AmountMinor: p.AmountMinor, CurrencyCode: p.CurrencyCode, Direction: p.Direction, Merchant: p.Merchant, CardHint: p.CardHint, ParserID: p.ParserID, OccurredAt: p.OccurredAt}
	q.suggestions[pgconv.UUIDString(p.NotificationID)] = row
	return row, nil
}

type submitTx struct {
	q     db.Querier
	calls int
}

func (tx *submitTx) InTx(_ context.Context, fn func(db.Querier) error) error {
	tx.calls++
	return fn(tx.q)
}

func submitFixture(t *testing.T) (*Handler, *submitQuerier, *submitTx) {
	t.Helper()
	box, err := crypto.NewBox("MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	q := newSubmitQuerier()
	tx := &submitTx{q: q}
	h := New(Options{Queries: q, Tx: tx, Box: box, Now: func() time.Time { return time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC) }})
	return h, q, tx
}

func TestSubmitNotificationsStoresSealedTextAndIsIdempotent(t *testing.T) {
	h, q, tx := submitFixture(t)
	raw, err := os.ReadFile("../parser/testdata/uk_1.txt")
	if err != nil {
		t.Fatal(err)
	}
	item := &capturev1.CapturedNotification{DeviceId: "device-a", NotificationKey: "key-a", PackageName: "com.bank.mobile", Title: "Покупка", Text: string(raw)}
	first, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{item}}))
	if err != nil {
		t.Fatal(err)
	}
	if len(q.rows) != 1 || first.Msg.Results[0].Result != capturev1.SubmitResult_SUBMIT_RESULT_ACCEPTED || first.Msg.Results[0].SuggestionId == "" || len(q.rows[0].TextSealed) == 0 || string(q.rows[0].TextSealed) == item.Text {
		t.Fatalf("first result=%+v row=%+v", first.Msg.Results[0], q.rows)
	}
	second, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{item}}))
	if err != nil {
		t.Fatal(err)
	}
	if len(q.rows) != 1 || second.Msg.Results[0].Result != capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE || second.Msg.Results[0].NotificationId != first.Msg.Results[0].NotificationId || second.Msg.Results[0].SuggestionId != first.Msg.Results[0].SuggestionId || tx.calls != 2 {
		t.Fatalf("duplicate=%+v rows=%d tx=%d", second.Msg.Results[0], len(q.rows), tx.calls)
	}
}

func TestSubmitNotificationsRejectsDisabledAndDisallowedItemsPerItem(t *testing.T) {
	h, q, tx := submitFixture(t)
	items := []*capturev1.CapturedNotification{{DeviceId: "d", NotificationKey: "not-allowed", PackageName: "com.other.app"}, {DeviceId: "d", NotificationKey: "bad", PackageName: "bad"}}
	resp, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: items}))
	if err != nil || len(resp.Msg.Results) != 2 || resp.Msg.Results[0].RejectReason != capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_NOT_ALLOWED || resp.Msg.Results[1].RejectReason != capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_INVALID || len(q.rows) != 0 || tx.calls != 0 {
		t.Fatalf("response=%+v err=%v rows=%d tx=%d", resp, err, len(q.rows), tx.calls)
	}
	q.settings[settingsKey(pgconv.MustUUID(testFamilyID), pgconv.MustUUID(testMemberAID))] = db.CaptureSetting{Enabled: false}
	resp, err = h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{{DeviceId: "d", NotificationKey: "disabled", PackageName: "com.bank.mobile"}}}))
	if err != nil || resp.Msg.Results[0].RejectReason != capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_DISABLED {
		t.Fatalf("disabled response=%+v err=%v", resp, err)
	}
}

func TestSubmitNotificationsHonorsDeletedKeyTombstone(t *testing.T) {
	h, q, tx := submitFixture(t)
	q.tombstones[submitKey("device-a", "deleted")] = true
	resp, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{{DeviceId: "device-a", NotificationKey: "deleted", PackageName: "com.bank.mobile"}}}))
	if err != nil || resp.Msg.Results[0].Result != capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE || len(q.rows) != 0 || tx.calls != 1 {
		t.Fatalf("response=%+v err=%v rows=%d tx=%d", resp, err, len(q.rows), tx.calls)
	}
}

func TestSubmitNotificationsEmptyAllowListRejectsAllPackages(t *testing.T) {
	h, q, _ := submitFixture(t)
	q.settings[settingsKey(pgconv.MustUUID(testFamilyID), pgconv.MustUUID(testMemberAID))] = db.CaptureSetting{Enabled: true}
	resp, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{{DeviceId: "device-a", NotificationKey: "key-empty-list", PackageName: "com.other.bank"}}}))
	if err != nil || resp.Msg.Results[0].Result != capturev1.SubmitResult_SUBMIT_RESULT_REJECTED || resp.Msg.Results[0].RejectReason != capturev1.SubmitRejectReason_SUBMIT_REJECT_REASON_NOT_ALLOWED || len(q.rows) != 0 {
		t.Fatalf("response=%+v err=%v rows=%d", resp, err, len(q.rows))
	}
}

func TestDuplicateSubmissionDoesNotScanCaptureHistory(t *testing.T) {
	h, q, _ := submitFixture(t)
	familyID, userID := pgconv.MustUUID(testFamilyID), pgconv.MustUUID(testMemberAID)
	for i := range 250 {
		q.rows = append(q.rows, db.CapturedNotification{ID: pgconv.MustUUID(testSuggestionAID), FamilyID: familyID, UserID: userID, DeviceID: "device-a", NotificationKey: fmt.Sprintf("key-%d", i)})
	}
	item := &capturev1.CapturedNotification{DeviceId: "device-a", NotificationKey: "key-249", PackageName: "com.bank.mobile"}
	response, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{item}}))
	if err != nil {
		t.Fatal(err)
	}
	if response.Msg.Results[0].Result != capturev1.SubmitResult_SUBMIT_RESULT_DUPLICATE {
		t.Fatalf("result = %v, want duplicate", response.Msg.Results[0].Result)
	}
	if q.keyLookups != 1 || q.historyLists != 0 || len(q.rows) != 250 {
		t.Fatalf("key lookups = %d, history lists = %d, stored rows = %d", q.keyLookups, q.historyLists, len(q.rows))
	}
}

type failingSuggestionQuerier struct{ *submitQuerier }

func (q failingSuggestionQuerier) InsertSuggestion(context.Context, db.InsertSuggestionParams) (db.Suggestion, error) {
	return db.Suggestion{}, errors.New("suggestion insert failed")
}

func TestSubmitNotificationsNeverLogsNotificationContent(t *testing.T) {
	raw, err := os.ReadFile("../parser/testdata/monobank/uk_purchase.txt")
	if err != nil {
		t.Fatal(err)
	}
	body := strings.TrimSpace(string(raw))
	const title = "private-title-marker"
	const unparsed = "private-unparsed-marker"
	var logs bytes.Buffer
	box, err := crypto.NewBox("MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	submit := func(q db.Querier, key, text string) error {
		h := New(Options{Queries: q, Tx: &submitTx{q: q}, Box: box, Log: slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))})
		item := &capturev1.CapturedNotification{DeviceId: "device-a", NotificationKey: key, PackageName: "com.bank.mobile", Title: title, Text: text}
		_, err := h.SubmitNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.SubmitNotificationsRequest{Notifications: []*capturev1.CapturedNotification{item}}))
		return err
	}
	ok := newSubmitQuerier()
	if err := submit(ok, "parsed", body); err != nil {
		t.Fatal(err)
	}
	if err := submit(ok, "unparsed", unparsed); err != nil {
		t.Fatal(err)
	}
	failing := failingSuggestionQuerier{newSubmitQuerier()}
	if err := submit(failing, "failing", body); connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("error = %v, want internal", err)
	}
	got := logs.String()
	if !strings.Contains(got, "suggestion insert failed") {
		t.Fatalf("internal error path was not logged through the handler logger: %q", got)
	}
	merchant := ""
	for _, suggestion := range ok.suggestions {
		merchant = suggestion.Merchant
	}
	if merchant == "" {
		t.Fatal("fixture produced no merchant to look for")
	}
	for _, secret := range []string{body, title, unparsed, merchant} {
		if strings.Contains(got, secret) {
			t.Fatalf("log contains notification content %q: %s", secret, got)
		}
	}
}
