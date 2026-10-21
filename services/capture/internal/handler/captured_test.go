package handler

import (
	"context"
	"errors"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	capturev1 "github.com/nnc/family-manager/sdk/go/capture/v1"
	"github.com/nnc/family-manager/services/capture/db"
	"github.com/nnc/family-manager/services/capture/internal/crypto"
)

const testCapturedID = "99999999-9999-4999-8999-999999999999"

type capturedQuerier struct {
	*fakeQuerier
	owner         string
	notifications []db.CapturedNotification
	suggestions   map[string]db.Suggestion
	deleted       []db.DeleteCapturedNotificationParams
	tombstones    []db.InsertDeletedNotificationKeyParams
	deleteErr     error
}

func newCapturedQuerier(owner string, rows ...db.CapturedNotification) *capturedQuerier {
	return &capturedQuerier{fakeQuerier: newFakeQuerier(), owner: owner, notifications: append([]db.CapturedNotification(nil), rows...), suggestions: make(map[string]db.Suggestion)}
}

func (q *capturedQuerier) ListCapturedNotifications(_ context.Context, arg db.ListCapturedNotificationsParams) ([]db.CapturedNotification, error) {
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return []db.CapturedNotification{}, nil
	}
	return append([]db.CapturedNotification(nil), q.notifications...), nil
}

func (q *capturedQuerier) GetSuggestionByNotification(_ context.Context, arg db.GetSuggestionByNotificationParams) (db.Suggestion, error) {
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	row, ok := q.suggestions[pgconv.UUIDString(arg.NotificationID)]
	if !ok || row.FamilyID != arg.FamilyID || row.UserID != arg.UserID {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	return row, nil
}

func (q *capturedQuerier) GetCapturedNotification(_ context.Context, arg db.GetCapturedNotificationParams) (db.CapturedNotification, error) {
	if pgconv.UUIDString(arg.FamilyID) != testFamilyID || pgconv.UUIDString(arg.UserID) != q.owner {
		return db.CapturedNotification{}, pgx.ErrNoRows
	}
	for _, row := range q.notifications {
		if row.ID == arg.ID && row.FamilyID == arg.FamilyID && row.UserID == arg.UserID {
			return row, nil
		}
	}
	return db.CapturedNotification{}, pgx.ErrNoRows
}

func (q *capturedQuerier) InsertDeletedNotificationKey(_ context.Context, arg db.InsertDeletedNotificationKeyParams) (db.DeletedNotificationKey, error) {
	q.tombstones = append(q.tombstones, arg)
	return db.DeletedNotificationKey{FamilyID: arg.FamilyID, UserID: arg.UserID, DeviceID: arg.DeviceID, NotificationKey: arg.NotificationKey}, nil
}

func (q *capturedQuerier) DeleteCapturedNotification(_ context.Context, arg db.DeleteCapturedNotificationParams) (int64, error) {
	q.deleted = append(q.deleted, arg)
	if q.deleteErr != nil {
		return 0, q.deleteErr
	}
	for i, row := range q.notifications {
		if row.ID == arg.ID && row.FamilyID == arg.FamilyID && row.UserID == arg.UserID {
			q.notifications = append(q.notifications[:i], q.notifications[i+1:]...)
			delete(q.suggestions, pgconv.UUIDString(row.ID))
			return 1, nil
		}
	}
	return 0, nil
}

type capturedTransaction struct {
	q     db.Querier
	calls int
}

func (tx *capturedTransaction) InTx(_ context.Context, fn func(db.Querier) error) error {
	tx.calls++
	q, ok := tx.q.(*capturedQuerier)
	if !ok {
		return fn(tx.q)
	}
	notifications := append([]db.CapturedNotification(nil), q.notifications...)
	tombstones := append([]db.InsertDeletedNotificationKeyParams(nil), q.tombstones...)
	deleted := append([]db.DeleteCapturedNotificationParams(nil), q.deleted...)
	suggestions := make(map[string]db.Suggestion, len(q.suggestions))
	for key, suggestion := range q.suggestions {
		suggestions[key] = suggestion
	}
	if err := fn(tx.q); err != nil {
		q.notifications = notifications
		q.tombstones = tombstones
		q.deleted = deleted
		q.suggestions = suggestions
		return err
	}
	return nil
}

func capturedFixture(t *testing.T) (*Handler, *capturedQuerier, *capturedTransaction, db.CapturedNotification) {
	t.Helper()
	box, err := crypto.NewBox("MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC)
	row := db.CapturedNotification{
		ID: pgconv.MustUUID(testCapturedID), FamilyID: pgconv.MustUUID(testFamilyID), UserID: pgconv.MustUUID(testMemberAID),
		DeviceID: "device-a", NotificationKey: "notification-a", PackageName: "com.bank.mobile",
		PostedAt: pgconv.TimestampFrom(now), ReceivedAt: pgconv.TimestampFrom(now),
	}
	row.TitleSealed, err = box.Seal("Payment received", crypto.Owner("capture", testFamilyID, testMemberAID, testCapturedID, "title"))
	if err != nil {
		t.Fatal(err)
	}
	row.TextSealed, err = box.Seal("125 UAH at Store", crypto.Owner("capture", testFamilyID, testMemberAID, testCapturedID, "text"))
	if err != nil {
		t.Fatal(err)
	}
	q := newCapturedQuerier(testMemberAID, row)
	tx := &capturedTransaction{q: q}
	return New(Options{Queries: q, Tx: tx, Box: box}), q, tx, row
}

func TestListCapturedNotificationsDecryptsOwnerAndIncludesSuggestionAfterPurge(t *testing.T) {
	h, q, _, row := capturedFixture(t)
	suggestion := db.Suggestion{
		ID: pgconv.MustUUID(testSuggestionAID), FamilyID: row.FamilyID, UserID: row.UserID, NotificationID: row.ID,
		Status: "confirmed", AmountMinor: 12500, CurrencyCode: "UAH", Direction: "debit", Merchant: "Store",
		OccurredAt: row.PostedAt, CreatedAt: row.ReceivedAt,
	}
	q.suggestions[pgconv.UUIDString(row.ID)] = suggestion
	resp, err := h.ListCapturedNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListCapturedNotificationsRequest{}))
	if err != nil {
		t.Fatalf("ListCapturedNotifications: %v", err)
	}
	if len(resp.Msg.Notifications) != 1 || resp.Msg.Notifications[0].Title != "Payment received" || resp.Msg.Notifications[0].Text != "125 UAH at Store" {
		t.Fatalf("decrypted notifications = %+v", resp.Msg.Notifications)
	}
	if resp.Msg.Notifications[0].Suggestion == nil || resp.Msg.Notifications[0].Suggestion.Id != testSuggestionAID {
		t.Fatalf("suggestion summary = %+v", resp.Msg.Notifications[0].Suggestion)
	}

	q.notifications[0].TitleSealed = nil
	q.notifications[0].TextSealed = nil
	resp, err = h.ListCapturedNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListCapturedNotificationsRequest{}))
	if err != nil {
		t.Fatalf("ListCapturedNotifications purged: %v", err)
	}
	got := resp.Msg.Notifications[0]
	if !got.TextPurged || got.Title != "" || got.Text != "" || got.Suggestion == nil {
		t.Fatalf("purged notification = %+v", got)
	}
}

func TestListCapturedNotificationsRejectsSealedFieldsMovedFromAnotherRow(t *testing.T) {
	h, q, _, row := capturedFixture(t)
	q.notifications[0].ID = pgconv.MustUUID(testSuggestionAID)
	q.notifications[0].NotificationKey = pgconv.UUIDString(row.ID)
	if _, err := h.ListCapturedNotifications(settingsContext(testMemberAID), connect.NewRequest(&capturev1.ListCapturedNotificationsRequest{})); connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("moved sealed fields opened: %v", err)
	}
}

func TestListCapturedNotificationsIsMemberScoped(t *testing.T) {
	h, _, _, _ := capturedFixture(t)
	resp, err := h.ListCapturedNotifications(settingsContext(testMemberBID), connect.NewRequest(&capturev1.ListCapturedNotificationsRequest{}))
	if err != nil {
		t.Fatalf("ListCapturedNotifications other member: %v", err)
	}
	if len(resp.Msg.Notifications) != 0 {
		t.Fatalf("member received another member's notifications: %+v", resp.Msg.Notifications)
	}
}

func TestDeleteCapturedNotificationCreatesTombstoneAtomicallyAndCascades(t *testing.T) {
	h, q, tx, row := capturedFixture(t)
	q.suggestions[pgconv.UUIDString(row.ID)] = suggestionFixture(testSuggestionAID, testMemberAID, "dismissed", time.Now())
	resp, err := h.DeleteCapturedNotification(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DeleteCapturedNotificationRequest{NotificationId: testCapturedID}))
	if err != nil {
		t.Fatalf("DeleteCapturedNotification: %v", err)
	}
	if resp.Msg == nil || tx.calls != 1 || len(q.tombstones) != 1 || len(q.deleted) != 1 {
		t.Fatalf("delete effects tx=%d tombstones=%+v deletes=%+v", tx.calls, q.tombstones, q.deleted)
	}
	if q.tombstones[0].DeviceID != row.DeviceID || q.tombstones[0].NotificationKey != row.NotificationKey || len(q.notifications) != 0 || len(q.suggestions) != 0 {
		t.Fatalf("delete/tombstone/cascade state tombstones=%+v notifications=%d suggestions=%d", q.tombstones, len(q.notifications), len(q.suggestions))
	}
}

func TestDeleteCapturedNotificationIsMemberScoped(t *testing.T) {
	h, _, tx, _ := capturedFixture(t)
	_, err := h.DeleteCapturedNotification(settingsContext(testMemberBID), connect.NewRequest(&capturev1.DeleteCapturedNotificationRequest{NotificationId: testCapturedID}))
	if connect.CodeOf(err) != connect.CodeNotFound || tx.calls != 1 {
		t.Fatalf("error=%v code=%v tx calls=%d", err, connect.CodeOf(err), tx.calls)
	}
}

func TestDeleteCapturedNotificationRollsBackTombstoneWhenDeleteFails(t *testing.T) {
	h, q, _, row := capturedFixture(t)
	q.suggestions[pgconv.UUIDString(row.ID)] = suggestionFixture(testSuggestionAID, testMemberAID, "dismissed", time.Now())
	q.deleteErr = errors.New("delete failed")
	_, err := h.DeleteCapturedNotification(settingsContext(testMemberAID), connect.NewRequest(&capturev1.DeleteCapturedNotificationRequest{NotificationId: testCapturedID}))
	if err == nil || len(q.tombstones) != 0 || len(q.notifications) != 1 || len(q.suggestions) != 1 {
		t.Fatalf("error=%v tombstones=%+v", err, q.tombstones)
	}
}

var _ db.Querier = (*capturedQuerier)(nil)
var _ Tx = (*capturedTransaction)(nil)
