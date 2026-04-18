package handler

import (
	"context"
	"log/slog"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
)

type publishedBus struct{ count int }

func (b *publishedBus) PublishWithID(context.Context, events.Subject, string, proto.Message) error {
	b.count++
	return nil
}

func TestPushAndTelegramDeliverIndependently(t *testing.T) {
	for _, telegramFirst := range []bool{false, true} {
		h, store, _ := newTestHandler(t)
		task := seedTask(store, "Due", sergiy)
		setTaskOccurrence(store, task, "2026-08-30T12:00:00Z")
		r := seedReminder(store, sergiy, kindTaskDue, task.ID, "2026-08-30T12:00:00Z", testNow.Add(-time.Minute))
		bus := &publishedBus{}
		poster := schedule.NewReminderPoster(store, bus, func() time.Time { return testNow }, slog.New(slog.DiscardHandler))

		push := func() {
			t.Helper()
			for range 2 {
				if _, err := poster.PostDueReminders(context.Background()); err != nil {
					t.Fatalf("PostDueReminders: %v", err)
				}
			}
		}
		telegram := func() {
			t.Helper()
			res, err := h.ListMyDueReminders(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{}))
			if err != nil {
				t.Fatalf("ListMyDueReminders: %v", err)
			}
			if len(res.Msg.GetReminders()) != 1 {
				t.Fatalf("telegramFirst=%v: telegram sees %d reminders, want 1", telegramFirst, len(res.Msg.GetReminders()))
			}
			if _, err := h.AckReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: id(r.ID)})); err != nil {
				t.Fatalf("AckReminder: %v", err)
			}
		}

		if telegramFirst {
			telegram()
			push()
		} else {
			push()
			telegram()
		}
		if bus.count != 1 {
			t.Errorf("telegramFirst=%v: pushed %d times, want 1", telegramFirst, bus.count)
		}
	}
}

func TestCompleteThenReopenDoesNotRedeliver(t *testing.T) {
	for _, delivered := range []string{"push", "telegram"} {
		h, store, _ := newTestHandler(t)
		task := seedTask(store, "Due", sergiy)
		setTaskOccurrence(store, task, "2026-08-30T12:00:00Z")
		r := seedReminder(store, sergiy, kindTaskDue, task.ID, "2026-08-30T12:00:00Z", testNow.Add(-time.Minute))
		bus := &publishedBus{}
		poster := schedule.NewReminderPoster(store, bus, func() time.Time { return testNow }, slog.New(slog.DiscardHandler))
		post := func() {
			t.Helper()
			if _, err := poster.PostDueReminders(context.Background()); err != nil {
				t.Fatalf("PostDueReminders: %v", err)
			}
		}
		if delivered == "push" {
			post()
		} else if _, err := h.AckReminder(ctxOf(sergiy), connect.NewRequest(&tasksv1.AckReminderRequest{ReminderId: id(r.ID)})); err != nil {
			t.Fatalf("AckReminder: %v", err)
		}
		pushed := bus.count

		if _, err := h.CompleteTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.CompleteTaskRequest{TaskId: id(task.ID)})); err != nil {
			t.Fatalf("CompleteTask: %v", err)
		}
		if _, err := h.ReopenTask(ctxOf(sergiy), connect.NewRequest(&tasksv1.ReopenTaskRequest{TaskId: id(task.ID)})); err != nil {
			t.Fatalf("ReopenTask: %v", err)
		}
		post()
		res, err := h.ListMyDueReminders(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{}))
		if err != nil {
			t.Fatalf("ListMyDueReminders: %v", err)
		}
		if bus.count != pushed {
			t.Errorf("%s delivered first: pushed again after reopen (%d -> %d)", delivered, pushed, bus.count)
		}
		if n := len(res.Msg.GetReminders()); n != 0 {
			t.Errorf("%s delivered first: telegram sees %d reminders after reopen, want 0", delivered, n)
		}
	}
}

func TestListMyDueRemindersSkipsReminderOlderThanTheWindow(t *testing.T) {
	h, store, _ := newTestHandler(t)
	task := seedTask(store, "Old", sergiy)
	setTaskOccurrence(store, task, "2026-08-30T12:00:00Z")
	seedReminder(store, sergiy, kindTaskDue, task.ID, "2026-08-30T12:00:00Z", testNow.Add(-reminderMaxAge-time.Minute))

	res, err := h.ListMyDueReminders(ctxOf(sergiy), connect.NewRequest(&tasksv1.ListMyDueRemindersRequest{}))
	if err != nil {
		t.Fatalf("ListMyDueReminders: %v", err)
	}
	if n := len(res.Msg.GetReminders()); n != 0 {
		t.Errorf("got %d stale reminders, want none", n)
	}
}
