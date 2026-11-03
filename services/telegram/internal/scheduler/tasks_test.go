package scheduler

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/db"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
	"google.golang.org/protobuf/types/known/timestamppb"
)

type fakeLinks struct {
	links []db.TelegramLink
	err   error
}

func (f fakeLinks) ListAllLinks(context.Context) ([]db.TelegramLink, error) {
	return f.links, f.err
}

type fakeSessions struct {
	sessions map[int64]*session.Session
	seen     []int64
}

func (f *fakeSessions) Session(_ context.Context, telegramUserID int64) (*session.Session, error) {
	f.seen = append(f.seen, telegramUserID)
	userSession, ok := f.sessions[telegramUserID]
	if !ok {
		return nil, session.ErrNotLinked
	}
	return userSession, nil
}

type fakeTasks struct {
	reminders  []*tasksv1.Reminder
	digest     *tasksv1.GetDigestResponse
	listErr    error
	ackErr     error
	digestErr  error
	markErr    error
	listAuth   []string
	ackIDs     []string
	ackAuth    []string
	digestAuth []string
	marked     []string
	markAuth   []string
}

func (f *fakeTasks) ListMyDueReminders(_ context.Context, req *connect.Request[tasksv1.ListMyDueRemindersRequest]) (*connect.Response[tasksv1.ListMyDueRemindersResponse], error) {
	f.listAuth = append(f.listAuth, req.Header().Get("Authorization"))
	if f.listErr != nil {
		return nil, f.listErr
	}
	return connect.NewResponse(&tasksv1.ListMyDueRemindersResponse{Reminders: f.reminders}), nil
}

func (f *fakeTasks) AckReminder(_ context.Context, req *connect.Request[tasksv1.AckReminderRequest]) (*connect.Response[tasksv1.AckReminderResponse], error) {
	f.ackIDs = append(f.ackIDs, req.Msg.GetReminderId())
	f.ackAuth = append(f.ackAuth, req.Header().Get("Authorization"))
	if f.ackErr != nil {
		return nil, f.ackErr
	}
	return connect.NewResponse(&tasksv1.AckReminderResponse{}), nil
}

func (f *fakeTasks) GetDigest(_ context.Context, req *connect.Request[tasksv1.GetDigestRequest]) (*connect.Response[tasksv1.GetDigestResponse], error) {
	f.digestAuth = append(f.digestAuth, req.Header().Get("Authorization"))
	if f.digestErr != nil {
		return nil, f.digestErr
	}
	return connect.NewResponse(f.digest), nil
}

func (f *fakeTasks) MarkDigestSent(_ context.Context, req *connect.Request[tasksv1.MarkDigestSentRequest]) (*connect.Response[tasksv1.MarkDigestSentResponse], error) {
	f.marked = append(f.marked, req.Msg.GetDate())
	f.markAuth = append(f.markAuth, req.Header().Get("Authorization"))
	if f.markErr != nil {
		return nil, f.markErr
	}
	return connect.NewResponse(&tasksv1.MarkDigestSentResponse{}), nil
}

type fakeSender struct {
	messages []telegram.SendMessageParams
	err      error
}

func (f *fakeSender) SendMessage(_ context.Context, params telegram.SendMessageParams) (telegram.Message, error) {
	if f.err != nil {
		return telegram.Message{}, f.err
	}
	f.messages = append(f.messages, params)
	return telegram.Message{}, nil
}

func TestTasksSchedulerDeliversRemindersAndDueDigestForLinkedUser(t *testing.T) {
	links := fakeLinks{links: []db.TelegramLink{{TelegramUserID: 42, ChatID: 99}}}
	sessions := &fakeSessions{sessions: map[int64]*session.Session{
		42: {UserID: "user-42", AccessToken: "token-42", Locale: "en"},
	}}
	tasks := &fakeTasks{
		reminders: []*tasksv1.Reminder{{
			Id: "reminder-1", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE,
			Task: &tasksv1.Task{Title: "Pay <rent>"}, RemindAt: timestamppb.New(time.Date(2026, 10, 10, 9, 15, 0, 0, time.UTC)),
		}},
		digest: &tasksv1.GetDigestResponse{Due: true, Date: "2026-10-10", Today: []*tasksv1.Task{{Title: "Call", DueTime: "09:00:00"}}},
	}
	sender := &fakeSender{}
	scheduler := NewTasks(TaskOptions{
		Links: links, Sessions: sessions, Tasks: tasks, Sender: sender,
		Now: func() time.Time { return time.Date(2026, 10, 10, 8, 1, 0, 0, time.UTC) },
	})

	if err := scheduler.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if !reflect.DeepEqual(sessions.seen, []int64{42}) {
		t.Fatalf("session users = %v, want [42]", sessions.seen)
	}
	if !reflect.DeepEqual(tasks.listAuth, []string{"Bearer token-42"}) || !reflect.DeepEqual(tasks.ackAuth, []string{"Bearer token-42"}) || !reflect.DeepEqual(tasks.digestAuth, []string{"Bearer token-42"}) || !reflect.DeepEqual(tasks.markAuth, []string{"Bearer token-42"}) {
		t.Fatalf("RPC auth list=%v ack=%v digest=%v mark=%v", tasks.listAuth, tasks.ackAuth, tasks.digestAuth, tasks.markAuth)
	}
	if !reflect.DeepEqual(tasks.ackIDs, []string{"reminder-1"}) {
		t.Fatalf("ack ids = %v", tasks.ackIDs)
	}
	if !reflect.DeepEqual(tasks.marked, []string{"2026-10-10"}) {
		t.Fatalf("marked dates = %v", tasks.marked)
	}
	if len(sender.messages) != 2 || sender.messages[0].ChatID != 99 || sender.messages[0].ReplyMarkup == nil {
		t.Fatalf("messages = %+v", sender.messages)
	}
	wantCallbacks := []string{"rma:reminder-1", "rms1:reminder-1", "rmsd:reminder-1"}
	buttons := sender.messages[0].ReplyMarkup.InlineKeyboard[0]
	gotCallbacks := []string{buttons[0].CallbackData, buttons[1].CallbackData, buttons[2].CallbackData}
	if !reflect.DeepEqual(gotCallbacks, wantCallbacks) {
		t.Fatalf("reminder callbacks = %v, want %v", gotCallbacks, wantCallbacks)
	}
	if sender.messages[0].Text == "" || sender.messages[1].Text == "" {
		t.Fatal("scheduler sent an empty message")
	}
}

type fakeZones string

func (z fakeZones) Timezone(context.Context, string) (string, error) { return string(z), nil }

func TestTasksSchedulerWritesTimesInTheUsersZone(t *testing.T) {
	tasks := &fakeTasks{
		reminders: []*tasksv1.Reminder{{
			Id: "reminder-1", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE,
			Task: &tasksv1.Task{Title: "Rent"}, RemindAt: timestamppb.New(time.Date(2026, 10, 10, 9, 15, 0, 0, time.UTC)),
		}},
		digest: &tasksv1.GetDigestResponse{Due: true, Date: "2026-10-10"},
	}
	sender := &fakeSender{}
	scheduler := NewTasks(TaskOptions{
		Links:    fakeLinks{links: []db.TelegramLink{{TelegramUserID: 42, ChatID: 99}}},
		Sessions: &fakeSessions{sessions: map[int64]*session.Session{42: {AccessToken: "token", Locale: "en"}}},
		Tasks:    tasks, Sender: sender, Zones: fakeZones("Europe/Kyiv"),
		Now: func() time.Time { return time.Date(2026, 10, 10, 8, 1, 0, 0, time.UTC) },
	})

	if err := scheduler.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if len(sender.messages) != 2 {
		t.Fatalf("messages = %+v", sender.messages)
	}
	if got := sender.messages[0].Text; !strings.Contains(got, "Rent is due 10 October at 12:15.") {
		t.Errorf("reminder = %q", got)
	}
	if got := sender.messages[1].Text; !strings.Contains(got, "10 October") || strings.Contains(got, "2026-10-10") {
		t.Errorf("digest = %q", got)
	}
}

func TestTasksSchedulerDeliversSeparatelyToEachLinkedUser(t *testing.T) {
	links := fakeLinks{links: []db.TelegramLink{
		{TelegramUserID: 42, ChatID: 420},
		{TelegramUserID: 84, ChatID: 840},
	}}
	sessions := &fakeSessions{sessions: map[int64]*session.Session{
		42: {UserID: "user-42", AccessToken: "token-42", Locale: "en"},
		84: {UserID: "user-84", AccessToken: "token-84", Locale: "uk"},
	}}
	tasks := &fakeTasks{
		reminders: []*tasksv1.Reminder{{
			Id: "reminder-1", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE,
			Task: &tasksv1.Task{Title: "Task"},
		}},
		digest: &tasksv1.GetDigestResponse{Due: true, Date: "2026-10-10"},
	}
	sender := &fakeSender{}
	scheduler := NewTasks(TaskOptions{
		Links: links, Sessions: sessions, Tasks: tasks, Sender: sender,
	})

	if err := scheduler.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if !reflect.DeepEqual(sessions.seen, []int64{42, 84}) {
		t.Fatalf("session users = %v, want [42 84]", sessions.seen)
	}
	wantAuth := []string{"Bearer token-42", "Bearer token-84"}
	if !reflect.DeepEqual(tasks.listAuth, wantAuth) || !reflect.DeepEqual(tasks.ackAuth, wantAuth) || !reflect.DeepEqual(tasks.digestAuth, wantAuth) || !reflect.DeepEqual(tasks.markAuth, wantAuth) {
		t.Fatalf("RPC auth list=%v ack=%v digest=%v mark=%v", tasks.listAuth, tasks.ackAuth, tasks.digestAuth, tasks.markAuth)
	}
	if !reflect.DeepEqual(tasks.ackIDs, []string{"reminder-1", "reminder-1"}) {
		t.Fatalf("ack ids = %v, want one ack per linked user", tasks.ackIDs)
	}
	if !reflect.DeepEqual(tasks.marked, []string{"2026-10-10", "2026-10-10"}) {
		t.Fatalf("marked dates = %v, want one mark per linked user", tasks.marked)
	}
	if len(sender.messages) != 4 {
		t.Fatalf("sent %d messages, want reminder and digest for each linked user", len(sender.messages))
	}
	wantChats := []int64{420, 420, 840, 840}
	for i, message := range sender.messages {
		if message.ChatID != wantChats[i] {
			t.Fatalf("message %d chat = %d, want %d", i, message.ChatID, wantChats[i])
		}
	}
}

func TestTasksSchedulerDoesNotAcknowledgeOrMarkWhenSendFails(t *testing.T) {
	tasks := &fakeTasks{
		reminders: []*tasksv1.Reminder{{Id: "reminder-1", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE, Task: &tasksv1.Task{Title: "Task"}}},
		digest:    &tasksv1.GetDigestResponse{Due: true, Date: "2026-10-10"},
	}
	scheduler := NewTasks(TaskOptions{
		Links:    fakeLinks{links: []db.TelegramLink{{TelegramUserID: 42, ChatID: 99}}},
		Sessions: &fakeSessions{sessions: map[int64]*session.Session{42: {AccessToken: "token"}}},
		Tasks:    tasks, Sender: &fakeSender{err: errors.New("telegram unavailable")},
	})
	if err := scheduler.RunOnce(context.Background()); err == nil {
		t.Fatal("RunOnce succeeded after Telegram send failures")
	}
	if len(tasks.ackIDs) != 0 || len(tasks.marked) != 0 {
		t.Fatalf("acknowledged %v and marked %v after send failure", tasks.ackIDs, tasks.marked)
	}
}

func TestTasksSchedulerSkipsDigestWhenNotDue(t *testing.T) {
	tasks := &fakeTasks{digest: &tasksv1.GetDigestResponse{Due: false}}
	sender := &fakeSender{}
	scheduler := NewTasks(TaskOptions{
		Links:    fakeLinks{links: []db.TelegramLink{{TelegramUserID: 42, ChatID: 99}}},
		Sessions: &fakeSessions{sessions: map[int64]*session.Session{42: {AccessToken: "token"}}},
		Tasks:    tasks, Sender: sender,
	})
	if err := scheduler.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if len(sender.messages) != 0 || len(tasks.marked) != 0 {
		t.Fatalf("messages=%d marks=%v, want none", len(sender.messages), tasks.marked)
	}
}

func TestTasksSchedulerContinuesAfterOneLinkedUserFails(t *testing.T) {
	tasks := &fakeTasks{digest: &tasksv1.GetDigestResponse{Due: false}}
	sessions := &fakeSessions{sessions: map[int64]*session.Session{2: {AccessToken: "token-2"}}}
	scheduler := NewTasks(TaskOptions{
		Links:    fakeLinks{links: []db.TelegramLink{{TelegramUserID: 1}, {TelegramUserID: 2, ChatID: 22}}},
		Sessions: sessions, Tasks: tasks, Sender: &fakeSender{},
	})
	if err := scheduler.RunOnce(context.Background()); err == nil {
		t.Fatal("RunOnce succeeded despite an unlinked session")
	}
	if !reflect.DeepEqual(sessions.seen, []int64{1, 2}) || !reflect.DeepEqual(tasks.listAuth, []string{"Bearer token-2"}) {
		t.Fatalf("sessions=%v list auth=%v", sessions.seen, tasks.listAuth)
	}
}

func TestTasksSchedulerPropagatesLinkListFailure(t *testing.T) {
	scheduler := NewTasks(TaskOptions{
		Links: fakeLinks{err: errors.New("db down")}, Sessions: &fakeSessions{},
		Tasks: &fakeTasks{}, Sender: &fakeSender{},
	})
	if err := scheduler.RunOnce(context.Background()); err == nil {
		t.Fatal("RunOnce succeeded with failed link listing")
	}
}
