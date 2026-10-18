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
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	"google.golang.org/protobuf/proto"
)

type memoryStore struct {
	row       db.FamilyEventOutbox
	attempts  int64
	lastError string
	published bool

	deadLettered bool
}

func (s *memoryStore) ClaimFamilyOutboxEvents(context.Context, db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error) {
	return []db.FamilyEventOutbox{s.row}, nil
}

func (s *memoryStore) MarkFamilyOutboxPublished(context.Context, pgtype.UUID) (int64, error) {
	s.published = true
	return 1, nil
}

func (s *memoryStore) RecordFamilyOutboxFailure(_ context.Context, arg db.RecordFamilyOutboxFailureParams) (int64, error) {
	s.attempts++
	s.lastError = *arg.LastError
	return 1, nil
}

type oneRow struct {
	adapter
	row     db.FamilyEventOutbox
	claimed bool
}

func (s *oneRow) Claim(context.Context, int, time.Duration) ([]outbox.Row, error) {
	if s.claimed {
		return nil, nil
	}
	s.claimed = true
	return []outbox.Row{toRow(s.row)}, nil
}

func (w *Worker) deliver(ctx context.Context, row db.FamilyEventOutbox) {
	_, _ = w.relay(&oneRow{adapter: adapter{w.store}, row: row}).ProcessOne(ctx)
}

func (w *Worker) drain(ctx context.Context) {
	_ = w.relay(adapter{w.store}).Drain(ctx)
}

type publisher struct {
	err error
	ids []string
}

func (p *publisher) PublishWithID(_ context.Context, _ events.Subject, id string, _ proto.Message) error {
	p.ids = append(p.ids, id)
	return p.err
}

func TestBrokerOutageRetainsOutboxEventUntilPublishAcknowledged(t *testing.T) {
	payload, err := proto.Marshal(&familyv1.MemberJoinedEvent{FamilyId: "family-1", UserId: "user-1", Revision: 4})
	if err != nil {
		t.Fatal(err)
	}
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:      pgconv.MustUUID("11111111-1111-4111-8111-111111111111"),
		Subject: string(events.SubjectFamilyMemberJoined), Payload: payload,
	}}
	worker := New(store, nil, nil)
	worker.deliver(context.Background(), store.row)
	if store.published || store.attempts != 1 || store.lastError == "" {
		t.Fatalf("outage state: published=%v attempts=%d error=%q", store.published, store.attempts, store.lastError)
	}

	bus := &publisher{}
	worker.publisher = bus
	worker.deliver(context.Background(), store.row)
	if !store.published {
		t.Fatal("event was not marked published after publisher acknowledgement")
	}
	if len(bus.ids) != 1 || bus.ids[0] != "11111111-1111-4111-8111-111111111111" {
		t.Fatalf("publish IDs = %v", bus.ids)
	}
}

func TestPublishErrorLeavesEventPendingAndPersistsError(t *testing.T) {
	payload, err := proto.Marshal(&familyv1.MemberInvitedEvent{InvitationId: "invitation-1"})
	if err != nil {
		t.Fatal(err)
	}
	store := &memoryStore{row: db.FamilyEventOutbox{
		ID:      pgconv.MustUUID("22222222-2222-4222-8222-222222222222"),
		Subject: string(events.SubjectFamilyMemberInvited), Payload: payload,
	}}
	worker := New(store, &publisher{err: errors.New("nats unavailable")}, nil)
	worker.deliver(context.Background(), store.row)
	if store.published || store.attempts != 1 || store.lastError != "nats unavailable" {
		t.Fatalf("failure state: published=%v attempts=%d error=%q", store.published, store.attempts, store.lastError)
	}
}
