package schedule

import (
	"context"
	"encoding/binary"
	"errors"
	"log/slog"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/tasks/db"
)

type backlogQuerier struct {
	db.Querier
	rows    []db.TaskReminder
	acked   map[pgtype.UUID]int
	broken  map[pgtype.UUID]bool
	lookups map[pgtype.UUID]int
	reads   int
	largest int
}

func newBacklog(total int) *backlogQuerier {
	q := &backlogQuerier{acked: map[pgtype.UUID]int{}, broken: map[pgtype.UUID]bool{}, lookups: map[pgtype.UUID]int{}}
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := range total {
		id := pgtype.UUID{Valid: true}
		binary.BigEndian.PutUint64(id.Bytes[8:], uint64(i+1))
		q.rows = append(q.rows, db.TaskReminder{
			ID: id, ItemID: id, Kind: "birthday",
			RemindAt: pgtype.Timestamptz{Time: base.Add(time.Duration(i) * time.Second), Valid: true},
		})
	}
	return q
}

func (q *backlogQuerier) ListDueReminders(_ context.Context, arg db.ListDueRemindersParams) ([]db.TaskReminder, error) {
	q.reads++
	var out []db.TaskReminder
	for _, r := range q.rows {
		if q.acked[r.ID] > 0 {
			continue
		}
		out = append(out, r)
		if len(out) == int(arg.MaxRows) {
			break
		}
	}
	q.largest = max(q.largest, len(out))
	return out, nil
}

func (q *backlogQuerier) GetBirthday(_ context.Context, arg db.GetBirthdayParams) (db.Birthday, error) {
	q.lookups[arg.ID]++
	if q.broken[arg.ID] {
		return db.Birthday{}, errors.New("gone")
	}
	return db.Birthday{ID: arg.ID, Name: "x"}, nil
}

func (q *backlogQuerier) MarkReminderPushed(ctx context.Context, arg db.MarkReminderPushedParams) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	q.acked[arg.ID]++
	return 1, nil
}

type countingBus struct {
	published int
	onPublish func(int)
}

func (b *countingBus) PublishWithID(context.Context, events.Subject, string, proto.Message) error {
	b.published++
	if b.onPublish != nil {
		b.onPublish(b.published)
	}
	return nil
}

func quiet() *slog.Logger { return slog.New(slog.DiscardHandler) }

func TestBacklogRemindersDrainTenThousand(t *testing.T) {
	const total = 10000
	q := newBacklog(total)
	q.broken[q.rows[0].ID] = true
	bus := &countingBus{}
	poster := NewReminderPoster(q, bus, time.Now, quiet())

	started := time.Now()
	passes, posted := 0, 0
	for posted < total-1 && passes < 3 {
		n, err := poster.PostDueReminders(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		posted += n
		passes++
		if q.lookups[q.rows[0].ID] != passes {
			t.Fatalf("a failing reminder was attempted %d times in %d passes", q.lookups[q.rows[0].ID], passes)
		}
	}
	if posted != total-1 || bus.published != total-1 || passes != 2 {
		t.Fatalf("posted=%d published=%d passes=%d, want %d in 2", posted, bus.published, passes, total-1)
	}
	for id, n := range q.acked {
		if n != 1 {
			t.Fatalf("reminder %v acknowledged %d times", id, n)
		}
	}
	if q.largest > reminderBatch || q.reads > passes*maxReminderBatches {
		t.Errorf("bounds exceeded: largest batch %d, reads %d", q.largest, q.reads)
	}
	t.Logf("perf: reminders backlog=%d seconds=%.3f errors=1", total, time.Since(started).Seconds())
}

func TestBacklogRemindersStopAtThePassBound(t *testing.T) {
	q := newBacklog(maxReminderBatches*reminderBatch + 50)
	posted, err := NewReminderPoster(q, &countingBus{}, time.Now, quiet()).PostDueReminders(context.Background())
	if err != nil || posted != maxReminderBatches*reminderBatch {
		t.Fatalf("posted=%d err=%v", posted, err)
	}
}

func TestBacklogRemindersShutdownAcksWhatWasPublished(t *testing.T) {
	q := newBacklog(1000)
	ctx, cancel := context.WithCancel(context.Background())
	bus := &countingBus{onPublish: func(n int) {
		if n == 150 {
			cancel()
		}
	}}
	posted, err := NewReminderPoster(q, bus, time.Now, quiet()).PostDueReminders(ctx)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v", err)
	}
	if posted != 150 || bus.published != 150 || len(q.acked) != 150 {
		t.Fatalf("posted=%d published=%d acked=%d, want 150", posted, bus.published, len(q.acked))
	}
}

func TestBacklogRemindersWithoutABusDoNotDrain(t *testing.T) {
	q := newBacklog(1000)
	posted, err := NewReminderPoster(q, nil, time.Now, quiet()).PostDueReminders(context.Background())
	if err != nil || posted != reminderBatch {
		t.Fatalf("posted=%d err=%v, want one batch", posted, err)
	}
}
