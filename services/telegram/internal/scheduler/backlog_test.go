package scheduler

import (
	"context"
	"errors"
	"log/slog"
	"testing"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/db"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

type cancellingSender struct {
	cancel context.CancelFunc
	sent   int
}

func (s *cancellingSender) SendMessage(context.Context, telegram.SendMessageParams) (telegram.Message, error) {
	s.sent++
	s.cancel()
	return telegram.Message{}, nil
}

func TestBacklogSchedulerShutdownAcksTheSentReminderAndStops(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	reminder := func(id string) *tasksv1.Reminder {
		return &tasksv1.Reminder{
			Id:   id,
			Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE,
			Task: &tasksv1.Task{Title: "t"},
		}
	}
	tasks := &fakeTasks{reminders: []*tasksv1.Reminder{reminder("a"), reminder("b")}}
	sender := &cancellingSender{cancel: cancel}
	sessions := &fakeSessions{sessions: map[int64]*session.Session{1: {AccessToken: "x"}, 2: {AccessToken: "y"}}}
	s := NewTasks(TaskOptions{
		Links:    fakeLinks{links: []db.TelegramLink{{TelegramUserID: 1, ChatID: 1}, {TelegramUserID: 2, ChatID: 2}}},
		Sessions: sessions, Tasks: tasks, Sender: sender, Log: slog.New(slog.DiscardHandler),
	})

	if err := s.RunOnce(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v", err)
	}
	if sender.sent != 1 || len(tasks.ackIDs) != 1 || tasks.ackIDs[0] != "a" || len(sessions.seen) != 1 {
		t.Fatalf("sent=%d acked=%v users=%v", sender.sent, tasks.ackIDs, sessions.seen)
	}
}
