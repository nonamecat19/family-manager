package retention

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/services/capture/db"
)

type fakeQuerier struct {
	notifications    []db.CapturedNotification
	suggestions      map[string]db.Suggestion
	purged           []string
	tombstoneCutoffs []time.Time
}

func (f *fakeQuerier) ListCapturedNotifications(_ context.Context, arg db.ListCapturedNotificationsParams) ([]db.CapturedNotification, error) {
	if arg.CursorReceivedAt.Valid {
		return nil, nil
	}
	return f.notifications, nil
}

func (f *fakeQuerier) GetSuggestionByNotification(_ context.Context, arg db.GetSuggestionByNotificationParams) (db.Suggestion, error) {
	suggestion, ok := f.suggestions[uuidKey(arg.NotificationID)]
	if !ok {
		return db.Suggestion{}, pgx.ErrNoRows
	}
	return suggestion, nil
}

func (f *fakeQuerier) PurgeNotificationText(_ context.Context, arg db.PurgeNotificationTextParams) (int64, error) {
	key := uuidKey(arg.ID)
	f.purged = append(f.purged, key)
	for i := range f.notifications {
		if uuidKey(f.notifications[i].ID) == key {
			f.notifications[i].TitleSealed = nil
			f.notifications[i].TextSealed = nil
		}
	}
	return 1, nil
}

func (f *fakeQuerier) DeleteOldDeletedNotificationKeys(_ context.Context, arg db.DeleteOldDeletedNotificationKeysParams) (int64, error) {
	f.tombstoneCutoffs = append(f.tombstoneCutoffs, arg.DeletedAt.Time)
	return 0, nil
}

type fakeMembers []Member

func (f fakeMembers) ListRetentionMembers(context.Context) ([]Member, error) {
	return f, nil
}

func TestRunOncePurgesAtRetentionBoundariesAndIsIdempotent(t *testing.T) {
	now := time.Date(2026, 10, 10, 12, 0, 0, 0, time.UTC)
	member := Member{FamilyID: uuid(1), UserID: uuid(2)}
	items := []struct {
		id        byte
		received  time.Time
		title     []byte
		text      []byte
		status    string
		decidedAt time.Time
		wantPurge bool
	}{
		{id: 1, received: now.Add(-90 * 24 * time.Hour), title: []byte("title"), status: "", wantPurge: true},
		{id: 2, received: now.Add(-90*24*time.Hour + time.Nanosecond), title: []byte("title"), status: "", wantPurge: false},
		{id: 3, received: now, title: []byte("title"), status: "confirmed", decidedAt: now.Add(-90 * 24 * time.Hour), wantPurge: true},
		{id: 4, received: now, title: []byte("title"), status: "dismissed", decidedAt: now.Add(-90*24*time.Hour + time.Nanosecond), wantPurge: false},
		{id: 5, received: now.Add(-365 * 24 * time.Hour), title: []byte("title"), status: "pending", wantPurge: true},
		{id: 6, received: now.Add(-365*24*time.Hour + time.Nanosecond), title: []byte("title"), status: "pending", wantPurge: false},
	}
	queries := &fakeQuerier{suggestions: make(map[string]db.Suggestion)}
	want := make(map[string]bool)
	for _, item := range items {
		id := uuid(item.id)
		queries.notifications = append(queries.notifications, db.CapturedNotification{
			ID: id, FamilyID: member.FamilyID, UserID: member.UserID,
			TitleSealed: item.title, TextSealed: []byte("text"),
			ReceivedAt: timestamp(item.received),
		})
		if item.status != "" {
			queries.suggestions[uuidKey(id)] = db.Suggestion{
				NotificationID: id, Status: item.status,
				DecidedAt: timestamp(item.decidedAt),
				Merchant:  "parsed merchant", AmountMinor: 1234,
			}
		}
		want[uuidKey(id)] = item.wantPurge
	}
	purger := New(Options{
		Queries:  queries,
		Members:  fakeMembers{member},
		Interval: time.Hour,
		Now:      func() time.Time { return now },
	})
	if err := purger.RunOnce(context.Background()); err != nil {
		t.Fatalf("first RunOnce: %v", err)
	}
	gotPurged := make(map[string]int)
	for _, key := range queries.purged {
		gotPurged[key]++
	}
	for key, expected := range want {
		if (gotPurged[key] == 1) != expected {
			t.Errorf("notification %s purged %t, want %t", key, gotPurged[key] == 1, expected)
		}
	}
	if len(queries.tombstoneCutoffs) != 1 || !queries.tombstoneCutoffs[0].Equal(now.Add(-tombstoneRetention).Add(time.Microsecond)) {
		t.Fatalf("tombstone cutoff = %v, want %v", queries.tombstoneCutoffs, now.Add(-tombstoneRetention).Add(time.Microsecond))
	}
	for key, suggestion := range queries.suggestions {
		if want[key] && (suggestion.Merchant != "parsed merchant" || suggestion.AmountMinor != 1234) {
			t.Errorf("parsed fields changed for %s: %+v", key, suggestion)
		}
	}
	if err := purger.RunOnce(context.Background()); err != nil {
		t.Fatalf("second RunOnce: %v", err)
	}
	if len(queries.purged) != len(wantTrue(want)) {
		t.Errorf("purge calls after second run = %d, want %d", len(queries.purged), len(wantTrue(want)))
	}
	if len(queries.tombstoneCutoffs) != 2 {
		t.Errorf("tombstone prune calls = %d, want 2", len(queries.tombstoneCutoffs))
	}
}

func TestRunOnceReturnsMemberListError(t *testing.T) {
	want := errors.New("member list failed")
	queries := &fakeQuerier{suggestions: make(map[string]db.Suggestion)}
	purger := New(Options{
		Queries: queries,
		Members: memberListerError{err: want},
		Now:     time.Now,
	})
	if err := purger.RunOnce(context.Background()); !errors.Is(err, want) {
		t.Fatalf("RunOnce error = %v, want wrapped %v", err, want)
	}
}

type memberListerError struct {
	err error
}

func (f memberListerError) ListRetentionMembers(context.Context) ([]Member, error) {
	return nil, f.err
}

func uuid(value byte) pgtype.UUID {
	var bytes [16]byte
	bytes[15] = value
	return pgtype.UUID{Bytes: bytes, Valid: true}
}

func uuidKey(value pgtype.UUID) string {
	return string(value.Bytes[:])
}

func timestamp(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func wantTrue(values map[string]bool) []string {
	var result []string
	for key, value := range values {
		if value {
			result = append(result, key)
		}
	}
	return result
}
