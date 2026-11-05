package outbox

import (
	"context"
	"encoding/binary"
	"errors"
	"log/slog"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
	"google.golang.org/protobuf/proto"
)

type backlogStore struct {
	Store
	pending []db.FamilyEventOutbox
	done    int
	failed  int
	largest int
}

func (s *backlogStore) ClaimFamilyOutboxEvents(_ context.Context, arg db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error) {
	n := min(int(arg.Limit), len(s.pending))
	rows := s.pending[:n]
	s.pending = s.pending[n:]
	s.largest = max(s.largest, n)
	return rows, nil
}

func (s *backlogStore) MarkFamilyOutboxPublished(context.Context, pgtype.UUID) (int64, error) {
	s.done++
	return 1, nil
}

func (s *backlogStore) RecordFamilyOutboxFailure(context.Context, db.RecordFamilyOutboxFailureParams) (int64, error) {
	s.failed++
	return 1, nil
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
		id := pgtype.UUID{Valid: true}
		binary.BigEndian.PutUint64(id.Bytes[8:], uint64(i+1))
		s.pending = append(s.pending, db.FamilyEventOutbox{ID: id, Subject: string(events.SubjectFamilyMemberInvited), Payload: payload})
	}
	return s
}

func TestBacklogOutboxDrainsTenThousand(t *testing.T) {
	const total = 10000
	s := backlog(t, total)
	w := New(s, &flakyPublisher{failEvery: 2000}, slog.New(slog.DiscardHandler))
	started := time.Now()
	w.drain(context.Background())
	if len(s.pending) != 0 || s.done+s.failed != total || s.failed != 5 {
		t.Fatalf("pending=%d done=%d failed=%d", len(s.pending), s.done, s.failed)
	}
	if s.largest > 50 {
		t.Fatalf("claimed %d at once", s.largest)
	}
	t.Logf("perf: family_outbox backlog=%d seconds=%.3f errors=%d", total, time.Since(started).Seconds(), s.failed)
}

func TestBacklogOutboxStopsOnShutdown(t *testing.T) {
	s := backlog(t, 500)
	ctx, cancel := context.WithCancel(context.Background())
	p := &flakyPublisher{onPublish: func(n int) {
		if n == 10 {
			cancel()
		}
	}}
	New(s, p, slog.New(slog.DiscardHandler)).drain(ctx)
	if p.calls != 10 {
		t.Fatalf("published %d after shutdown began at 10", p.calls)
	}
}
