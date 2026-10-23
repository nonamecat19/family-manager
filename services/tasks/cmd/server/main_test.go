package main

import (
	"context"
	"log/slog"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
)

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("TASKS_DATABASE_URL", "")
	if err := run(); err == nil {
		t.Fatal("expected error from missing config, got nil")
	}
}

type dueQuerier struct {
	db.Querier
	reads int
	acks  int
}

func (q *dueQuerier) ListDueReminders(context.Context, db.ListDueRemindersParams) ([]db.TaskReminder, error) {
	q.reads++
	id := pgtype.UUID{Valid: true, Bytes: [16]byte{1}}
	return []db.TaskReminder{{ID: id, ItemID: id, Kind: "birthday"}}, nil
}

func (q *dueQuerier) GetBirthday(context.Context, db.GetBirthdayParams) (db.Birthday, error) {
	return db.Birthday{Name: "x"}, nil
}

func (q *dueQuerier) AckReminder(context.Context, db.AckReminderParams) (int64, error) {
	q.acks++
	return 1, nil
}

func TestRemindersStayQueuedWithoutABus(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	q := &dueQuerier{}
	runReminders(ctx, q, nil, 10*time.Millisecond, slog.New(slog.DiscardHandler))
	if q.reads != 0 || q.acks != 0 {
		t.Fatalf("reads=%d acks=%d, want no work without a bus", q.reads, q.acks)
	}
}

func TestRemindersStayQueuedWhileNATSIsDown(t *testing.T) {
	bus, err := events.Connect(events.Config{URL: "nats://127.0.0.1:1", Name: "tasks-test", RetryOnFailedConnect: true})
	if err != nil {
		t.Fatal(err)
	}
	defer bus.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	q := &dueQuerier{}
	posted, err := schedule.NewReminderPoster(q, bus, time.Now, slog.New(slog.DiscardHandler)).PostDueReminders(ctx)
	if posted != 0 || q.acks != 0 {
		t.Fatalf("posted=%d acks=%d err=%v, want the reminder left queued", posted, q.acks, err)
	}
}
