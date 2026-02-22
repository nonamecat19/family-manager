package outbox

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/service/outbox"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"google.golang.org/protobuf/proto"
)

func deliver(w *Worker, store *memoryStore, row db.FinanceEventOutbox) {
	store.rows = []db.FinanceEventOutbox{row}
	_ = w.relay.Drain(context.Background())
}

func decode(subject events.Subject, payload []byte) (proto.Message, error) {
	return New(nil, nil, nil).relay.Decode(subject, payload)
}

type memoryStore struct {
	row                  db.FinanceEventOutbox
	rows                 []db.FinanceEventOutbox
	claims               []db.ClaimFinanceOutboxEventsParams
	publishedID          pgtype.UUID
	publishedCount       int
	publishedHasDeadline bool
	publishedDeadline    time.Time
	failure              db.RecordFinanceOutboxFailureParams
	failureCount         int
	failureHasDeadline   bool
	failureDeadline      time.Time
	deadLettered         []db.DeadLetterFinanceOutboxParams
}

func (s *memoryStore) ClaimFinanceOutboxEvents(_ context.Context, params db.ClaimFinanceOutboxEventsParams) ([]db.FinanceEventOutbox, error) {
	s.claims = append(s.claims, params)
	if s.rows != nil {
		if len(s.rows) == 0 {
			return nil, nil
		}
		rows := append([]db.FinanceEventOutbox(nil), s.rows[:1]...)
		s.rows = s.rows[1:]
		return rows, nil
	}
	return []db.FinanceEventOutbox{s.row}, nil
}

func (s *memoryStore) MarkFinanceOutboxPublished(ctx context.Context, id pgtype.UUID) (int64, error) {
	s.publishedID = id
	s.publishedCount++
	s.publishedDeadline, s.publishedHasDeadline = ctx.Deadline()
	return 1, nil
}

func (s *memoryStore) RecordFinanceOutboxFailure(ctx context.Context, params db.RecordFinanceOutboxFailureParams) (int64, error) {
	s.failure = params
	s.failureCount++
	s.failureDeadline, s.failureHasDeadline = ctx.Deadline()
	return 1, nil
}

type memoryPublisher struct {
	messageID   string
	subject     events.Subject
	message     proto.Message
	err         error
	calls       int
	hasDeadline bool
	deadline    time.Time
}

func (p *memoryPublisher) PublishWithID(ctx context.Context, subject events.Subject, messageID string, msg proto.Message) error {
	p.calls++
	p.subject = subject
	p.messageID = messageID
	p.message = msg
	p.deadline, p.hasDeadline = ctx.Deadline()
	return p.err
}

func outboxRow() db.FinanceEventOutbox {
	return db.FinanceEventOutbox{
		ID:      pgconv.MustUUID("11111111-1111-4111-8111-111111111111"),
		Subject: string(events.SubjectFinanceTransactionCreated),
		Payload: []byte(`{"familyId":"family-1","transactionId":"transaction-1"}`),
	}
}

func TestDeliverPublishesWithStableIDAndAcknowledges(t *testing.T) {
	store := &memoryStore{row: outboxRow()}
	bus := &memoryPublisher{}
	worker := New(store, bus, nil)
	deliver(worker, store, store.row)

	if bus.calls != 1 || bus.messageID != "11111111-1111-4111-8111-111111111111" {
		t.Fatalf("publish calls=%d message ID=%q", bus.calls, bus.messageID)
	}
	if bus.subject != events.SubjectFinanceTransactionCreated {
		t.Fatalf("published subject=%q", bus.subject)
	}
	if _, ok := bus.message.(*financev1.TransactionCreatedEvent); !ok {
		t.Fatalf("published message type=%T", bus.message)
	}
	if store.publishedCount != 1 || store.publishedID != store.row.ID {
		t.Fatalf("ack count=%d ID=%v, want ID=%v", store.publishedCount, store.publishedID, store.row.ID)
	}
	if !bus.hasDeadline || time.Until(bus.deadline) <= 0 || time.Until(bus.deadline) > worker.timeout {
		t.Fatalf("publish deadline=%v, want a deadline within %s", bus.deadline, worker.timeout)
	}
	if !store.publishedHasDeadline || time.Until(store.publishedDeadline) <= 0 || time.Until(store.publishedDeadline) > worker.timeout {
		t.Fatalf("ack deadline=%v, want a deadline within %s", store.publishedDeadline, worker.timeout)
	}
	if worker.lease < 2*worker.timeout {
		t.Fatalf("lease=%s, want at least twice the combined publish and ack timeout %s", worker.lease, 2*worker.timeout)
	}
	if store.failureCount != 0 {
		t.Fatalf("failure recorded %d times", store.failureCount)
	}
}

func TestDeliverPublishFailureRecordsRetryState(t *testing.T) {
	store := &memoryStore{row: outboxRow()}
	bus := &memoryPublisher{err: errors.New("broker unavailable")}
	deliver(New(store, bus, nil), store, store.row)

	if bus.calls != 1 {
		t.Fatalf("publish calls=%d, want 1", bus.calls)
	}
	if store.failureCount != 1 || store.failure.ID != store.row.ID {
		t.Fatalf("failure state count=%d ID=%v", store.failureCount, store.failure.ID)
	}
	if store.failure.LastError != "broker unavailable" {
		t.Fatalf("failure error=%q", store.failure.LastError)
	}
	worker := New(store, bus, nil)
	if !store.failureHasDeadline || time.Until(store.failureDeadline) <= 0 || time.Until(store.failureDeadline) > worker.timeout {
		t.Fatalf("failure deadline=%v, want a deadline within %s", store.failureDeadline, worker.timeout)
	}
	if !store.failure.RetryAfter.Valid || store.failure.RetryAfter.Microseconds != time.Second.Microseconds() {
		t.Fatalf("retry interval=%+v, want one second", store.failure.RetryAfter)
	}
	if store.publishedCount != 0 {
		t.Fatalf("event acknowledged %d times after publish failure", store.publishedCount)
	}
}

func TestDeliverWithoutPublisherRecordsRetryState(t *testing.T) {
	store := &memoryStore{row: outboxRow()}
	deliver(New(store, nil, nil), store, store.row)

	if store.failureCount != 1 || store.failure.ID != store.row.ID {
		t.Fatalf("failure state count=%d ID=%v", store.failureCount, store.failure.ID)
	}
	if store.failure.LastError != "finance outbox: event bus unavailable" {
		t.Fatalf("failure error=%q", store.failure.LastError)
	}
	if store.publishedCount != 0 {
		t.Fatalf("event acknowledged %d times without a publisher", store.publishedCount)
	}
}

func TestDrainClaimsOneEventWithLeaseBeyondPublishTimeout(t *testing.T) {
	first := outboxRow()
	second := outboxRow()
	second.ID = pgconv.MustUUID("22222222-2222-4222-8222-222222222222")
	store := &memoryStore{rows: []db.FinanceEventOutbox{first, second}}
	bus := &memoryPublisher{}
	worker := New(store, bus, nil)
	_ = worker.relay.Drain(context.Background())

	if bus.calls != 2 {
		t.Fatalf("publish calls=%d, want 2", bus.calls)
	}
	if len(store.claims) != 3 {
		t.Fatalf("claim calls=%d, want 3", len(store.claims))
	}
	if worker.lease < 3*worker.timeout {
		t.Fatalf("lease=%s, want at least three times the per-operation timeout %s", worker.lease, worker.timeout)
	}
	for i, claim := range store.claims {
		if claim.Limit != 1 {
			t.Errorf("claim %d limit=%d, want 1", i, claim.Limit)
		}
		if !claim.LeaseFor.Valid || time.Duration(claim.LeaseFor.Microseconds)*time.Microsecond < 5*worker.timeout {
			t.Errorf("claim %d lease=%+v is less than five times publish timeout %s", i, claim.LeaseFor, worker.timeout)
		}
	}
}

func TestDecodeFinanceTransactionCreated(t *testing.T) {
	msg, err := decode(events.SubjectFinanceTransactionCreated, []byte(`{"familyId":"family-1","transactionId":"transaction-1"}`))
	if err != nil {
		t.Fatal(err)
	}
	event, ok := msg.(*financev1.TransactionCreatedEvent)
	if !ok {
		t.Fatalf("decoded message type = %T", msg)
	}
	if event.GetFamilyId() != "family-1" || event.GetTransactionId() != "transaction-1" {
		t.Fatalf("decoded event = %+v", event)
	}
}

func TestDecodeRejectsUnknownSubjectAndMalformedPayload(t *testing.T) {
	if _, err := decode(events.Subject("finance.unknown.event"), []byte(`{}`)); err == nil {
		t.Fatal("unknown subject was accepted")
	}
	if _, err := decode(events.SubjectFinanceTransactionCreated, []byte(`{"transactionId":`)); err == nil {
		t.Fatal("malformed payload was accepted")
	}
}

func TestRetryDelayExponentialAndCapped(t *testing.T) {
	cases := []struct {
		attempts int64
		want     time.Duration
	}{
		{attempts: 0, want: time.Second},
		{attempts: 1, want: 2 * time.Second},
		{attempts: 3, want: 8 * time.Second},
		{attempts: 20, want: 5 * time.Minute},
	}
	for _, tc := range cases {
		if got := outbox.Backoff(tc.attempts); got != tc.want {
			t.Errorf("retryDelay(%d) = %s, want %s", tc.attempts, got, tc.want)
		}
	}
}
