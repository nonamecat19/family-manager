package tasks

import (
	"context"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/bot/bottest"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
)

type fixture struct {
	bot      *bot.Bot
	api      *bottest.API
	sessions *bottest.Sessions
	states   *bottest.States
	tasks    *fakeTasks
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	states := &bottest.States{}
	tasks := newFakeTasks()
	f := &fixture{api: api, sessions: sessions, states: states, tasks: tasks}

	opts := BotWithClient(tasks)
	opts.API = api.Client(t)
	opts.Sessions = sessions
	opts.States = states
	f.bot = bot.New(opts)
	return f
}

func TestTasksBotCommandsRegistered(t *testing.T) {
	f := newFixture(t)

	if err := f.bot.Connect(context.Background()); err != nil {
		t.Fatalf("Connect: %v", err)
	}

	f.api.Mu.Lock()
	defer f.api.Mu.Unlock()
	var names []string
	for _, c := range f.api.Commands {
		names = append(names, c.Command)
	}
	joined := strings.Join(names, ",")
	for _, want := range []string{"add", "today", "mine", "done", "help", "menu", "unlink"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("command menu %q is missing %q", joined, want)
		}
	}
	if strings.Contains(joined, "start") {
		t.Fatalf("hidden command leaked into the menu: %q", joined)
	}
}

func TestHelpShowsTasksCommands(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/help"))

	reply := f.api.Last(t)
	for _, want := range []string{"/add", "/today", "/mine", "/done", "/menu", "/unlink"} {
		if !strings.Contains(reply, want) {
			t.Fatalf("help %q missing %q", reply, want)
		}
	}
}

func TestAddCommandWithoutArgsShowsUsage(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAddUsage))
}

func TestAddCommandParsesTitleOnly(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesToday(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk today"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesTomorrow(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk tomorrow"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesUkrainianToday(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Купити молоко сьогодні"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Купити молоко"))
}

func TestAddCommandParsesUkrainianTomorrow(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Купити молоко завтра"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Купити молоко"))
}

func TestAddCommandParsesISODate(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk 2026-10-15"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesISODateWithTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk 2026-10-15 18:30"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesTodayWithTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk today 18:00"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandRejectsMalformedTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk today 9:xx"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksBadDate))
	if len(f.tasks.tasks) != 0 {
		t.Fatalf("created %d tasks for malformed time", len(f.tasks.tasks))
	}
}

func TestLooksLikeTimeAcceptsOnlyValidHHMM(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  bool
	}{
		{input: "09:00", want: true},
		{input: "23:59", want: true},
		{input: "9:00", want: false},
		{input: "09:0", want: false},
		{input: "24:00", want: false},
		{input: "09:60", want: false},
		{input: "9:xx", want: false},
		{input: "09:00:00", want: false},
	} {
		t.Run(tc.input, func(t *testing.T) {
			if got := looksLikeTime(tc.input); got != tc.want {
				t.Fatalf("looksLikeTime(%q) = %v, want %v", tc.input, got, tc.want)
			}
		})
	}
}

func TestAddCommandBadDateShowsError(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/add Buy milk 2026-13-45"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.TasksBadDate))
}

func TestRemindEscapesUserControlledTextInHTMLReply(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
	f.tasks.reminders = []*tasksv1.Reminder{
		{
			Id:       "r1",
			Kind:     tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE,
			Task:     &tasksv1.Task{Title: "<milk & honey>"},
			RemindAt: timestamppb.New(time.Date(2026, 10, 10, 9, 0, 0, 0, time.UTC)),
		},
		{
			Id:       "r2",
			Kind:     tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY,
			Birthday: &tasksv1.Birthday{Name: "<Sam & Alex>", NextOn: "2026-10-11", DaysUntil: 1},
		},
	}

	f.bot.Handle(context.Background(), bottest.Message("/remind"))

	reply := f.api.Last(t)
	for _, want := range []string{"&lt;milk &amp; honey&gt;", "&lt;Sam &amp; Alex&gt;"} {
		if !strings.Contains(reply, want) {
			t.Fatalf("reply %q missing escaped text %q", reply, want)
		}
	}
	for _, raw := range []string{"<milk & honey>", "<Sam & Alex>"} {
		if strings.Contains(reply, raw) {
			t.Fatalf("reply contains unescaped text %q: %q", raw, reply)
		}
	}
}

func TestRemindButtonsUseReminderCallbackPayloads(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
	f.tasks.reminders = []*tasksv1.Reminder{
		{Id: "task-reminder", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE, Task: &tasksv1.Task{Title: "Task"}, RemindAt: timestamppb.Now()},
		{Id: "birthday-reminder", Kind: tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY, Birthday: &tasksv1.Birthday{Name: "Birthday"}},
	}

	f.bot.Handle(context.Background(), bottest.Message("/remind"))

	msg := f.api.LastMessage(t)
	got := make(map[string]bool)
	for _, row := range msg.ReplyMarkup.InlineKeyboard {
		for _, button := range row {
			got[button.CallbackData] = true
		}
	}
	for _, want := range []string{
		"rma:task-reminder", "rms1:task-reminder", "rmsd:task-reminder",
		"rma:birthday-reminder", "rms1:birthday-reminder", "rmsd:birthday-reminder",
	} {
		if !got[want] {
			t.Errorf("reminder keyboard is missing callback payload %q", want)
		}
	}
}

func TestReminderAckCallbackSendsAuthorizedAckRequest(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Callback("rma:reminder-1"))

	f.tasks.mu.Lock()
	defer f.tasks.mu.Unlock()
	if len(f.tasks.ackedReminderIDs) != 1 || f.tasks.ackedReminderIDs[0] != "reminder-1" {
		t.Fatalf("ack reminder ids = %v, want [reminder-1]", f.tasks.ackedReminderIDs)
	}
	if len(f.tasks.reminderAuth) != 1 || f.tasks.reminderAuth[0] != "Bearer access-1" {
		t.Fatalf("ack authorization = %v, want Bearer access-1", f.tasks.reminderAuth)
	}
}

func TestReminderSnoozeCallbacksSendAuthorizedRequests(t *testing.T) {
	for _, tc := range []struct {
		name   string
		data   string
		option tasksv1.SnoozeOption
	}{
		{name: "one hour", data: "rms1:reminder-1", option: tasksv1.SnoozeOption_SNOOZE_OPTION_ONE_HOUR},
		{name: "tomorrow at 09:00", data: "rmsd:reminder-1", option: tasksv1.SnoozeOption_SNOOZE_OPTION_TOMORROW_MORNING},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

			f.bot.Handle(context.Background(), bottest.Callback(tc.data))

			f.tasks.mu.Lock()
			defer f.tasks.mu.Unlock()
			if len(f.tasks.snoozeRequests) != 1 {
				t.Fatalf("snooze requests = %d, want 1", len(f.tasks.snoozeRequests))
			}
			request := f.tasks.snoozeRequests[0]
			if request.GetReminderId() != "reminder-1" || request.GetOption() != tc.option {
				t.Fatalf("snooze request = (%q, %v), want (%q, %v)", request.GetReminderId(), request.GetOption(), "reminder-1", tc.option)
			}
			if len(f.tasks.reminderAuth) != 1 || f.tasks.reminderAuth[0] != "Bearer access-1" {
				t.Fatalf("snooze authorization = %v, want Bearer access-1", f.tasks.reminderAuth)
			}
		})
	}
}

func TestTodayCommandShowsTasksDueToday(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	now := time.Now()
	today := now.Format(time.DateOnly)
	tomorrow := now.AddDate(0, 0, 1).Format(time.DateOnly)

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Task due today",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		DueOn:    today,
		DueTime:  "10:00",
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}
	f.tasks.tasks["t2"] = &tasksv1.Task{
		Id:       "t2",
		Title:    "Task due tomorrow",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		DueOn:    tomorrow,
		DueTime:  "10:00",
		Priority: tasksv1.Priority_PRIORITY_LOW,
	}
	f.tasks.tasks["t3"] = &tasksv1.Task{
		Id:       "t3",
		Title:    "Task done today",
		Status:   tasksv1.TaskStatus_TASK_STATUS_DONE,
		DueOn:    today,
		DueTime:  "10:00",
		Priority: tasksv1.Priority_PRIORITY_HIGH,
	}

	f.bot.Handle(context.Background(), bottest.Message("/today"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, "Task due today")
	bottest.Contains(t, reply, "10:00")
	if strings.Contains(reply, "Task due tomorrow") {
		t.Fatalf("tomorrow task should not appear in /today: %s", reply)
	}
	if strings.Contains(reply, "Task done today") {
		t.Fatalf("done task should not appear in /today: %s", reply)
	}
}

func TestMineCommandShowsOpenTasksAssignedToMe(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "My open task",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		DueOn:    "2026-10-15",
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}
	f.tasks.tasks["t2"] = &tasksv1.Task{
		Id:       "t2",
		Title:    "My done task",
		Status:   tasksv1.TaskStatus_TASK_STATUS_DONE,
		DueOn:    "2026-10-15",
		Priority: tasksv1.Priority_PRIORITY_LOW,
	}
	f.tasks.tasks["t3"] = &tasksv1.Task{
		Id:       "t3",
		Title:    "Other task",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		DueOn:    "2026-10-15",
		Priority: tasksv1.Priority_PRIORITY_HIGH,
	}

	f.bot.Handle(context.Background(), bottest.Message("/mine"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, "My open task")
	if strings.Contains(reply, "My done task") {
		t.Fatalf("done task should not appear in /mine: %s", reply)
	}
	bottest.Contains(t, reply, "Other task")
}

func TestDoneCommandShowsKeyboardWithOpenTasks(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Task one",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}
	f.tasks.tasks["t2"] = &tasksv1.Task{
		Id:       "t2",
		Title:    "Task two",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		Priority: tasksv1.Priority_PRIORITY_LOW,
	}
	f.tasks.tasks["t3"] = &tasksv1.Task{
		Id:       "t3",
		Title:    "Done task",
		Status:   tasksv1.TaskStatus_TASK_STATUS_DONE,
		Priority: tasksv1.Priority_PRIORITY_HIGH,
	}

	f.bot.Handle(context.Background(), bottest.Message("/done"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.TasksPickDone))
	msg := f.api.LastMessage(t)
	if msg.ReplyMarkup == nil {
		t.Fatal("expected keyboard with done buttons")
	}
	foundOne := false
	foundTwo := false
	for _, row := range msg.ReplyMarkup.InlineKeyboard {
		for _, btn := range row {
			if strings.Contains(btn.Text, "Task one") {
				foundOne = true
			}
			if strings.Contains(btn.Text, "Task two") {
				foundTwo = true
			}
			if strings.Contains(btn.Text, "Done task") {
				t.Fatalf("done task should not appear in /done keyboard: %s", btn.Text)
			}
		}
	}
	if !foundOne {
		t.Fatalf("expected Task one button in keyboard")
	}
	if !foundTwo {
		t.Fatalf("expected Task two button in keyboard")
	}
	found := false
	for _, row := range msg.ReplyMarkup.InlineKeyboard {
		for _, btn := range row {
			if btn.CallbackData == "tdone:t1" || btn.CallbackData == "tdone:t2" {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("expected done callback buttons in keyboard")
	}
}

func TestDonePickMarksTaskDone(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Task to complete",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}

	f.bot.Handle(context.Background(), bottest.Callback("tdone:t1"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.TasksMarkedDone))
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.TasksDoneOK, "Task to complete"))

	if f.tasks.tasks["t1"].Status != tasksv1.TaskStatus_TASK_STATUS_DONE {
		t.Fatalf("task should be marked done, got %v", f.tasks.tasks["t1"].Status)
	}
}

func TestDonePickAlreadyDoneShowsError(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Already done",
		Status:   tasksv1.TaskStatus_TASK_STATUS_DONE,
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}

	f.bot.Handle(context.Background(), bottest.Callback("tdone:t1"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.TasksAlreadyDone))
}

func TestDonePickNotFoundShowsError(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Callback("tdone:nonexistent"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.TasksGone))
}

func TestFreeTextGoesToOnText(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("random text"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.OnlyButtons))
}
