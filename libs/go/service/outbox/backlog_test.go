package outbox

import (
	"context"
	"errors"
	"strconv"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

type backlogStore struct {
	pending []Row
	done    int
	failed  int
	largest int
}

func (s *backlogStore) Claim(_ context.Context, limit int, _ time.Duration) ([]Row, error) {
	n := min(limit, len(s.pending))
	rows := s.pending[:n]
	s.pending = s.pending[n:]
	s.largest = max(s.largest, n)
	return rows, nil
}

func (s *backlogStore) MarkPublished(context.Context, string) error {
	s.done++
	return nil
}

func (s *backlogStore) RecordFailure(context.Context, string, error, time.Duration) error {
	s.failed++
	return nil
}

func (s *backlogStore) DeadLetter(context.Context, string, string) error {
	return errors.New("no row in the backlog is poisoned")
}

type flakyPublisher struct {
	calls     int
	failEvery int
	onPublish func(int)
}

func (p *flakyPublisher) PublishWithID(context.Context, events.Subject, string, proto.Message) error {
	p.calls++
	if p.onPublish != nil {
		p.onPublish(p.calls)
	}
	if p.failEvery > 0 && p.calls%p.failEvery == 0 {
		return errors.New("broker slow")
	}
	return nil
}

func backlog(t *testing.T, total int) *backlogStore {
	t.Helper()
	payload, err := proto.Marshal(&familyv1.MemberInvitedEvent{InvitationId: "invitation"})
	if err != nil {
		t.Fatal(err)
	}
	s := &backlogStore{}
	for i := range total {
		s.pending = append(s.pending, Row{ID: strconv.Itoa(i + 1), Subject: string(events.SubjectFamilyMemberInvited), Payload: payload})
	}
	return s
}

func backlogRelay(s Store, p Publisher) *Relay {
	return New(Options{Service: "family", Store: s, Publisher: p, Registry: familyRegistry, Batch: 50,
		Worker: "service_outbox_backlog", Log: discard()})
}

func TestBacklogOutboxDrainsTenThousand(t *testing.T) {
	const total = 10000
	s := backlog(t, total)
	started := time.Now()
	if err := backlogRelay(s, &flakyPublisher{failEvery: 2000}).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(s.pending) != 0 || s.done+s.failed != total || s.failed != 5 {
		t.Fatalf("pending=%d done=%d failed=%d", len(s.pending), s.done, s.failed)
	}
	if s.largest > 50 {
		t.Fatalf("claimed %d at once", s.largest)
	}
	t.Logf("perf: service_outbox backlog=%d seconds=%.3f errors=%d", total, time.Since(started).Seconds(), s.failed)
}

func TestBacklogOutboxStopsOnShutdown(t *testing.T) {
	s := backlog(t, 500)
	ctx, cancel := context.WithCancel(context.Background())
	p := &flakyPublisher{onPublish: func(n int) {
		if n == 10 {
			cancel()
		}
	}}
	if err := backlogRelay(s, p).Drain(ctx); err != nil {
		t.Fatal(err)
	}
	if p.calls != 10 {
		t.Fatalf("published %d after shutdown began at 10", p.calls)
	}
}
