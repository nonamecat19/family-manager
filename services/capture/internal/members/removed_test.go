package members

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

var cleanupNames = []string{"suggestions", "notifications", "tombstones", "prefill", "settings"}

type fakeStore struct {
	q         *fakeQuerier
	called    bool
	committed bool
}

func (s *fakeStore) InTx(ctx context.Context, fn func(db.Querier) error) error {
	s.called = true
	err := fn(s.q)
	s.committed = err == nil
	return err
}

type fakeQuerier struct {
	db.Querier
	calls    []string
	familyID pgtype.UUID
	userID   pgtype.UUID
	failAt   string
	failure  error
}

func (q *fakeQuerier) check(name string, familyID, userID pgtype.UUID) (int64, error) {
	q.calls = append(q.calls, name)
	if familyID != q.familyID || userID != q.userID {
		return 0, fmt.Errorf("%s received unexpected member scope", name)
	}
	if name == q.failAt {
		return 0, q.failure
	}
	return 1, nil
}

func (q *fakeQuerier) CleanupSuggestionsOnFamilyMemberRemoved(_ context.Context, arg db.CleanupSuggestionsOnFamilyMemberRemovedParams) (int64, error) {
	return q.check("suggestions", arg.FamilyID, arg.UserID)
}

func (q *fakeQuerier) CleanupCapturedNotificationsOnFamilyMemberRemoved(_ context.Context, arg db.CleanupCapturedNotificationsOnFamilyMemberRemovedParams) (int64, error) {
	return q.check("notifications", arg.FamilyID, arg.UserID)
}

func (q *fakeQuerier) CleanupOnFamilyMemberRemoved(_ context.Context, arg db.CleanupOnFamilyMemberRemovedParams) (int64, error) {
	return q.check("tombstones", arg.FamilyID, arg.UserID)
}

func (q *fakeQuerier) CleanupPrefillRulesOnFamilyMemberRemoved(_ context.Context, arg db.CleanupPrefillRulesOnFamilyMemberRemovedParams) (int64, error) {
	return q.check("prefill", arg.FamilyID, arg.UserID)
}

func (q *fakeQuerier) CleanupCaptureSettingsOnFamilyMemberRemoved(_ context.Context, arg db.CleanupCaptureSettingsOnFamilyMemberRemovedParams) (int64, error) {
	return q.check("settings", arg.FamilyID, arg.UserID)
}

func eventPayload(t *testing.T, familyID, userID string) []byte {
	t.Helper()
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: familyID, UserId: userID})
	if err != nil {
		t.Fatal(err)
	}
	return payload
}

func newTestHandler(t *testing.T, failAt string, failure error) (*MemberRemoved, *fakeStore) {
	t.Helper()
	var family pgtype.UUID
	if err := family.Scan("00000000-0000-4000-8000-000000000001"); err != nil {
		t.Fatal(err)
	}
	var user pgtype.UUID
	if err := user.Scan("00000000-0000-4000-8000-000000000002"); err != nil {
		t.Fatal(err)
	}
	q := &fakeQuerier{familyID: family, userID: user, failAt: failAt, failure: failure}
	store := &fakeStore{q: q}
	return NewMemberRemoved(store, slog.New(slog.NewTextHandler(io.Discard, nil))), store
}

const testFamilyID = "00000000-0000-4000-8000-000000000001"
const testUserID = "00000000-0000-4000-8000-000000000002"

func TestHandleCleansEveryMemberTableWithinTransaction(t *testing.T) {
	handler, store := newTestHandler(t, "", nil)
	payload := eventPayload(t, testFamilyID, testUserID)

	if err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, payload); err != nil {
		t.Fatal(err)
	}
	if !store.called || !store.committed {
		t.Fatalf("transaction called=%v committed=%v", store.called, store.committed)
	}
	if !reflect.DeepEqual(store.q.calls, cleanupNames) {
		t.Fatalf("cleanup calls = %v, want %v", store.q.calls, cleanupNames)
	}
}

func TestHandlePropagatesCleanupErrorsForRetry(t *testing.T) {
	failure := errors.New("database unavailable")
	for index, name := range cleanupNames {
		t.Run(name, func(t *testing.T) {
			handler, store := newTestHandler(t, name, failure)
			err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, eventPayload(t, testFamilyID, testUserID))
			if !errors.Is(err, failure) {
				t.Fatalf("Handle() error = %v, want wrapped database error", err)
			}
			if !store.called || store.committed {
				t.Fatalf("transaction called=%v committed=%v", store.called, store.committed)
			}
			if got := len(store.q.calls); got != index+1 {
				t.Fatalf("cleanup calls = %v, failed at %s", store.q.calls, name)
			}
		})
	}
}

func TestHandleAcknowledgesInvalidEventBeforeTransaction(t *testing.T) {
	tests := []struct {
		name    string
		subject events.Subject
		payload []byte
	}{
		{name: "wrong subject", subject: "family.member.joined", payload: eventPayload(t, testFamilyID, testUserID)},
		{name: "malformed protobuf", subject: events.SubjectFamilyMemberRemoved, payload: []byte{0xff}},
		{name: "invalid family id", subject: events.SubjectFamilyMemberRemoved, payload: eventPayload(t, "bad", testUserID)},
		{name: "invalid user id", subject: events.SubjectFamilyMemberRemoved, payload: eventPayload(t, testFamilyID, "bad")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			handler, store := newTestHandler(t, "", nil)
			if err := handler.Handle(context.Background(), tt.subject, tt.payload); err != nil {
				t.Fatalf("Handle() error = %v, want invalid event acknowledged", err)
			}
			if store.called {
				t.Fatal("transaction started for invalid event")
			}
		})
	}
}

func TestHandleRepeatedDeliveryIsIdempotent(t *testing.T) {
	handler, store := newTestHandler(t, "", nil)
	payload := eventPayload(t, testFamilyID, testUserID)
	for range 2 {
		if err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, payload); err != nil {
			t.Fatal(err)
		}
	}
	if got, want := len(store.q.calls), len(cleanupNames)*2; got != want {
		t.Fatalf("cleanup calls = %d, want %d", got, want)
	}
}
