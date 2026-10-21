package members

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/capture/db"
)

const testFamilyID = "00000000-0000-4000-8000-000000000001"
const testUserID = "00000000-0000-4000-8000-000000000002"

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
	calls      []string
	familyID   pgtype.UUID
	userID     pgtype.UUID
	revision   int64
	generation int64
	active     bool
	removed    int64
	failAt     string
	failure    error
}

func (q *fakeQuerier) removedGeneration() int64 {
	if q.removed != 0 {
		return q.removed
	}
	return q.generation
}

func (q *fakeQuerier) LockCaptureMembership(_ context.Context, arg db.LockCaptureMembershipParams) (db.LockCaptureMembershipRow, error) {
	if arg.FamilyID != q.familyID || arg.UserID != q.userID {
		return db.LockCaptureMembershipRow{}, errors.New("unexpected member scope")
	}
	return db.LockCaptureMembershipRow{MembershipGeneration: q.generation, Active: q.active}, nil
}

func (q *fakeQuerier) ApplyCaptureMemberRemoved(_ context.Context, arg db.ApplyCaptureMemberRemovedParams) (db.ApplyCaptureMemberRemovedRow, error) {
	if arg.FamilyID != q.familyID || arg.UserID != q.userID {
		return db.ApplyCaptureMemberRemovedRow{}, errors.New("unexpected member scope")
	}
	if arg.Revision <= q.revision {
		return db.ApplyCaptureMemberRemovedRow{}, pgx.ErrNoRows
	}
	q.revision, q.generation, q.active = arg.Revision, arg.MembershipGeneration, false
	return db.ApplyCaptureMemberRemovedRow{Revision: q.revision, MembershipGeneration: q.generation, Active: q.active}, nil
}

func (q *fakeQuerier) cleanup(name string, familyID, userID pgtype.UUID, generation int64) (int64, error) {
	q.calls = append(q.calls, name)
	if familyID != q.familyID || userID != q.userID {
		return 0, fmt.Errorf("%s received unexpected member scope", name)
	}
	if generation != q.removedGeneration() {
		return 0, fmt.Errorf("%s received unexpected generation %d", name, generation)
	}
	if name == q.failAt {
		return 0, q.failure
	}
	return 1, nil
}

func (q *fakeQuerier) CleanupCaptureGenerationOnMemberRemoved(_ context.Context, arg db.CleanupCaptureGenerationOnMemberRemovedParams) (int64, error) {
	return q.cleanup("suggestions", arg.FamilyID, arg.UserID, arg.MembershipGeneration)
}

func (q *fakeQuerier) CleanupCapturedGenerationOnMemberRemoved(_ context.Context, arg db.CleanupCapturedGenerationOnMemberRemovedParams) (int64, error) {
	return q.cleanup("notifications", arg.FamilyID, arg.UserID, arg.MembershipGeneration)
}

func (q *fakeQuerier) CleanupDeletedKeysGenerationOnMemberRemoved(_ context.Context, arg db.CleanupDeletedKeysGenerationOnMemberRemovedParams) (int64, error) {
	return q.cleanup("tombstones", arg.FamilyID, arg.UserID, arg.MembershipGeneration)
}

func (q *fakeQuerier) CleanupPrefillGenerationOnMemberRemoved(_ context.Context, arg db.CleanupPrefillGenerationOnMemberRemovedParams) (int64, error) {
	return q.cleanup("prefill", arg.FamilyID, arg.UserID, arg.MembershipGeneration)
}

func (q *fakeQuerier) CleanupSettingsGenerationOnMemberRemoved(_ context.Context, arg db.CleanupSettingsGenerationOnMemberRemovedParams) (int64, error) {
	return q.cleanup("settings", arg.FamilyID, arg.UserID, arg.MembershipGeneration)
}

func removedPayload(t *testing.T, revision, generation int64) []byte {
	t.Helper()
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamilyID, UserId: testUserID, Revision: revision, MembershipGeneration: generation})
	if err != nil {
		t.Fatal(err)
	}
	return payload
}

func newTestHandler(t *testing.T, revision int64, failAt string, failure error) (*MemberRemoved, *fakeStore) {
	t.Helper()
	var family, user pgtype.UUID
	if err := family.Scan(testFamilyID); err != nil {
		t.Fatal(err)
	}
	if err := user.Scan(testUserID); err != nil {
		t.Fatal(err)
	}
	q := &fakeQuerier{familyID: family, userID: user, revision: revision, generation: 2, active: true, failAt: failAt, failure: failure}
	store := &fakeStore{q: q}
	return NewMemberRemoved(store, slog.New(slog.NewTextHandler(io.Discard, nil))), store
}

func TestHandleCleansOnlyRemovedGenerationWithinTransaction(t *testing.T) {
	handler, store := newTestHandler(t, 4, "", nil)
	payload := removedPayload(t, 5, 2)
	if err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, payload); err != nil {
		t.Fatal(err)
	}
	if !store.called || !store.committed {
		t.Fatalf("transaction called=%v committed=%v", store.called, store.committed)
	}
	if !reflect.DeepEqual(store.q.calls, cleanupNames) {
		t.Fatalf("cleanup calls = %v, want %v", store.q.calls, cleanupNames)
	}
	if store.q.active || store.q.generation != 2 || store.q.revision != 5 {
		t.Fatalf("membership after removal = revision %d generation %d active %v", store.q.revision, store.q.generation, store.q.active)
	}
}

func TestHandlePropagatesCleanupErrorsForRetry(t *testing.T) {
	failure := errors.New("database unavailable")
	for index, name := range cleanupNames {
		t.Run(name, func(t *testing.T) {
			handler, store := newTestHandler(t, 4, name, failure)
			err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removedPayload(t, 5, 2))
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

func TestHandleRemovalAfterRejoinCleansOnlyTheEndedGeneration(t *testing.T) {
	handler, store := newTestHandler(t, 7, "", nil)
	store.q.revision, store.q.generation, store.q.active, store.q.removed = 8, 8, true, 6
	if err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removedPayload(t, 7, 6)); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(store.q.calls, cleanupNames) || !store.committed {
		t.Fatalf("cleanup calls = %v committed=%v, want %v", store.q.calls, store.committed, cleanupNames)
	}
	if store.q.revision != 8 || store.q.generation != 8 || !store.q.active {
		t.Fatalf("late removal changed current membership: revision=%d generation=%d active=%v", store.q.revision, store.q.generation, store.q.active)
	}
}

func TestHandleStaleRemovalOfTheCurrentGenerationDoesNothing(t *testing.T) {
	handler, store := newTestHandler(t, 8, "", nil)
	store.q.generation = 6
	if err := handler.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removedPayload(t, 7, 6)); err != nil {
		t.Fatal(err)
	}
	if len(store.q.calls) != 0 || !store.q.active {
		t.Fatalf("stale removal cleaned the current membership: calls=%v active=%v", store.q.calls, store.q.active)
	}
}

func TestHandleAcknowledgesInvalidEventBeforeTransaction(t *testing.T) {
	tests := []struct {
		name    string
		subject events.Subject
		payload []byte
	}{
		{name: "wrong subject", subject: "family.member.joined", payload: removedPayload(t, 1, 0)},
		{name: "malformed protobuf", subject: events.SubjectFamilyMemberRemoved, payload: []byte{0xff}},
		{name: "invalid family id", subject: events.SubjectFamilyMemberRemoved, payload: mustRemovedPayload(t, "bad", testUserID)},
		{name: "invalid user id", subject: events.SubjectFamilyMemberRemoved, payload: mustRemovedPayload(t, testFamilyID, "bad")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			handler, store := newTestHandler(t, 0, "", nil)
			if err := handler.Handle(context.Background(), tt.subject, tt.payload); err != nil {
				t.Fatalf("Handle() error = %v, want invalid event acknowledged", err)
			}
			if store.called {
				t.Fatal("transaction started for invalid event")
			}
		})
	}
}

func mustRemovedPayload(t *testing.T, familyID, userID string) []byte {
	t.Helper()
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: familyID, UserId: userID, Revision: 1})
	if err != nil {
		t.Fatal(err)
	}
	return payload
}
