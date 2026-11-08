package outbox

import (
	"context"
	"errors"
	"testing"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/family/db"
)

func (s *memoryStore) DeadLetterFamilyOutbox(_ context.Context, arg db.DeadLetterFamilyOutboxParams) (int64, error) {
	s.deadLettered = true
	s.lastError = *arg.LastError
	return 1, nil
}

func TestPoisonRowIsDeadLetteredAfterMaxAttempts(t *testing.T) {
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:       pgconv.MustUUID("33333333-3333-4333-8333-333333333333"),
		Subject:  "family.member.joined",
		Payload:  []byte{0xff},
		Attempts: MaxPoisonAttempts - 1,
	}}
	worker := New(store, &publisher{}, nil)
	worker.deliver(context.Background(), store.row)
	if !store.deadLettered || store.attempts != 0 || store.published {
		t.Fatalf("deadLettered=%v failures=%d published=%v", store.deadLettered, store.attempts, store.published)
	}
}

func TestPoisonRowBelowMaxAttemptsIsRetried(t *testing.T) {
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:       pgconv.MustUUID("44444444-4444-4444-8444-444444444444"),
		Subject:  "family.member.joined",
		Payload:  []byte{0xff},
		Attempts: 1,
	}}
	worker := New(store, &publisher{}, nil)
	worker.deliver(context.Background(), store.row)
	if store.deadLettered || store.attempts != 1 {
		t.Fatalf("deadLettered=%v failures=%d", store.deadLettered, store.attempts)
	}
}

func TestUnknownSubjectIsNeverDeadLettered(t *testing.T) {
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:       pgconv.MustUUID("66666666-6666-4666-8666-666666666666"),
		Subject:  "family.member.unknown",
		Attempts: 500,
	}}
	New(store, &publisher{}, nil).deliver(context.Background(), store.row)
	if store.deadLettered || store.attempts != 1 {
		t.Fatalf("deadLettered=%v failures=%d", store.deadLettered, store.attempts)
	}
}

func TestTransientPublishFailureIsNeverDeadLettered(t *testing.T) {
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:       pgconv.MustUUID("55555555-5555-4555-8555-555555555555"),
		Subject:  "family.member.joined",
		Attempts: 500,
	}}
	worker := New(store, &publisher{err: errors.New("down")}, nil)
	worker.deliver(context.Background(), store.row)
	if store.deadLettered || store.attempts != 1 {
		t.Fatalf("deadLettered=%v failures=%d", store.deadLettered, store.attempts)
	}
}
