package outbox

import (
	"context"
	"errors"
	"testing"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/finance/db"
)

type deadLetterStore = memoryStore

func (s *memoryStore) DeadLetterFinanceOutbox(_ context.Context, arg db.DeadLetterFinanceOutboxParams) (int64, error) {
	s.deadLettered = append(s.deadLettered, arg)
	return 1, nil
}

func TestPoisonRowIsDeadLetteredAfterMaxAttempts(t *testing.T) {
	store := &deadLetterStore{}
	row := db.FinanceEventOutbox{
		ID:       pgconv.MustUUID("33333333-3333-4333-8333-333333333333"),
		Subject:  "finance.transaction.created",
		Payload:  []byte(`{`),
		Attempts: MaxPoisonAttempts - 1,
	}
	New(store, &memoryPublisher{}, nil).deliver(context.Background(), row)
	if len(store.deadLettered) != 1 || store.failureCount != 0 || store.publishedCount != 0 {
		t.Fatalf("deadLettered=%d failures=%d published=%d", len(store.deadLettered), store.failureCount, store.publishedCount)
	}
}

func TestPoisonRowBelowMaxAttemptsIsRetried(t *testing.T) {
	store := &deadLetterStore{}
	row := db.FinanceEventOutbox{
		ID:       pgconv.MustUUID("44444444-4444-4444-8444-444444444444"),
		Subject:  "finance.transaction.created",
		Payload:  []byte(`{`),
		Attempts: 1,
	}
	New(store, &memoryPublisher{}, nil).deliver(context.Background(), row)
	if len(store.deadLettered) != 0 || store.failureCount != 1 {
		t.Fatalf("deadLettered=%d failures=%d", len(store.deadLettered), store.failureCount)
	}
}

func TestRowFromANewerBuildIsNeverDeadLettered(t *testing.T) {
	for name, row := range map[string]db.FinanceEventOutbox{
		"unknown subject": {Subject: "finance.unknown.thing", Payload: []byte(`{}`)},
		"unknown field":   {Subject: "finance.transaction.created", Payload: []byte(`{"addedLater":1}`)},
	} {
		store := &deadLetterStore{}
		row.ID = pgconv.MustUUID("55555555-5555-4555-8555-555555555555")
		row.Attempts = 500
		New(store, &memoryPublisher{}, nil).deliver(context.Background(), row)
		if len(store.deadLettered) != 0 || store.failureCount != 1 {
			t.Fatalf("%s: deadLettered=%d failures=%d", name, len(store.deadLettered), store.failureCount)
		}
	}
}

func TestTransientPublishFailureIsNeverDeadLettered(t *testing.T) {
	store := &deadLetterStore{}
	row := outboxRow()
	row.Attempts = 500
	New(store, &memoryPublisher{err: errors.New("down")}, nil).deliver(context.Background(), row)
	if len(store.deadLettered) != 0 || store.failureCount != 1 {
		t.Fatalf("deadLettered=%d failures=%d", len(store.deadLettered), store.failureCount)
	}
}
