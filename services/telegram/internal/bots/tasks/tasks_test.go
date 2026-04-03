package tasks

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	tasksv1 "github.com/nnc/family-manager/sdk/go/tasks/v1"
	"github.com/nnc/family-manager/services/telegram/db"
	"github.com/nnc/family-manager/services/telegram/internal/bot"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

type fixture struct {
	bot      *bot.Bot
	api      *fakeAPI
	sessions *fakeSessions
	states   *fakeStates
	tasks    *fakeTasks
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	api := newFakeAPI(t)
	sessions := newFakeSessions()
	states := &fakeStates{}
	tasks := newFakeTasks()
	f := &fixture{api: api, sessions: sessions, states: states, tasks: tasks}

	opts := BotWithClient(tasks)
	opts.API = api.client(t)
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

	f.api.mu.Lock()
	defer f.api.mu.Unlock()
	var names []string
	for _, c := range f.api.commands {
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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/help"))

	reply := f.api.last(t)
	for _, want := range []string{"/add", "/today", "/mine", "/done", "/menu", "/unlink"} {
		if !strings.Contains(reply, want) {
			t.Fatalf("help %q missing %q", reply, want)
		}
	}
}

func TestAddCommandWithoutArgsShowsUsage(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAddUsage))
}

func TestAddCommandParsesTitleOnly(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesToday(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk today"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesTomorrow(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk tomorrow"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesUkrainianToday(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Купити молоко сьогодні"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Купити молоко"))
}

func TestAddCommandParsesUkrainianTomorrow(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Купити молоко завтра"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Купити молоко"))
}

func TestAddCommandParsesISODate(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk 2026-10-15"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesISODateWithTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk 2026-10-15 18:30"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandParsesTodayWithTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk today 18:00"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksAdded, "Buy milk"))
}

func TestAddCommandRejectsMalformedTime(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk today 9:xx"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksBadDate))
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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("/add Buy milk 2026-13-45"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.TasksBadDate))
}

func TestRemindEscapesUserControlledTextInHTMLReply(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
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

	f.bot.Handle(context.Background(), message("/remind"))

	reply := f.api.last(t)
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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
	f.tasks.reminders = []*tasksv1.Reminder{
		{Id: "task-reminder", Kind: tasksv1.ReminderKind_REMINDER_KIND_TASK_DUE, Task: &tasksv1.Task{Title: "Task"}, RemindAt: timestamppb.Now()},
		{Id: "birthday-reminder", Kind: tasksv1.ReminderKind_REMINDER_KIND_BIRTHDAY, Birthday: &tasksv1.Birthday{Name: "Birthday"}},
	}

	f.bot.Handle(context.Background(), message("/remind"))

	msg := f.api.lastMessage(t)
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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), callback("rma:reminder-1"))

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
			f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

			f.bot.Handle(context.Background(), callback(tc.data))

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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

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

	f.bot.Handle(context.Background(), message("/today"))

	reply := f.api.last(t)
	contains(t, reply, "Task due today")
	contains(t, reply, "10:00")
	if strings.Contains(reply, "Task due tomorrow") {
		t.Fatalf("tomorrow task should not appear in /today: %s", reply)
	}
	if strings.Contains(reply, "Task done today") {
		t.Fatalf("done task should not appear in /today: %s", reply)
	}
}

func TestMineCommandShowsOpenTasksAssignedToMe(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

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

	f.bot.Handle(context.Background(), message("/mine"))

	reply := f.api.last(t)
	contains(t, reply, "My open task")
	if strings.Contains(reply, "My done task") {
		t.Fatalf("done task should not appear in /mine: %s", reply)
	}
	contains(t, reply, "Other task")
}

func TestDoneCommandShowsKeyboardWithOpenTasks(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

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

	f.bot.Handle(context.Background(), message("/done"))

	reply := f.api.last(t)
	contains(t, reply, i18n.T(i18n.Default, i18n.TasksPickDone))
	msg := f.api.lastMessage(t)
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
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Task to complete",
		Status:   tasksv1.TaskStatus_TASK_STATUS_OPEN,
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}

	f.bot.Handle(context.Background(), callback("tdone:t1"))

	reply := f.api.last(t)
	contains(t, reply, i18n.T(i18n.Default, i18n.TasksMarkedDone))
	contains(t, reply, i18n.T(i18n.Default, i18n.TasksDoneOK, "Task to complete"))

	if f.tasks.tasks["t1"].Status != tasksv1.TaskStatus_TASK_STATUS_DONE {
		t.Fatalf("task should be marked done, got %v", f.tasks.tasks["t1"].Status)
	}
}

func TestDonePickAlreadyDoneShowsError(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.tasks.tasks["t1"] = &tasksv1.Task{
		Id:       "t1",
		Title:    "Already done",
		Status:   tasksv1.TaskStatus_TASK_STATUS_DONE,
		Priority: tasksv1.Priority_PRIORITY_MEDIUM,
	}

	f.bot.Handle(context.Background(), callback("tdone:t1"))

	reply := f.api.last(t)
	contains(t, reply, i18n.T(i18n.Default, i18n.TasksAlreadyDone))
}

func TestDonePickNotFoundShowsError(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), callback("tdone:nonexistent"))

	reply := f.api.last(t)
	contains(t, reply, i18n.T(i18n.Default, i18n.TasksGone))
}

func TestFreeTextGoesToOnText(t *testing.T) {
	f := newFixture(t)
	f.sessions.linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), message("random text"))

	contains(t, f.api.last(t), i18n.T(i18n.Default, i18n.OnlyButtons))
}

type fakeAPI struct {
	server *httptest.Server

	mu       sync.Mutex
	sent     []sentMessage
	toasts   []string
	commands []telegram.BotCommand
}

type sentMessage struct {
	ChatID      int64                          `json:"chat_id"`
	MessageID   int64                          `json:"message_id"`
	Text        string                         `json:"text"`
	ParseMode   string                         `json:"parse_mode"`
	ReplyMarkup *telegram.InlineKeyboardMarkup `json:"reply_markup"`
	edited      bool
}

func newFakeAPI(t *testing.T) *fakeAPI {
	t.Helper()
	f := &fakeAPI{}

	mux := http.NewServeMux()
	mux.HandleFunc("/bottest-token/getMe", func(w http.ResponseWriter, _ *http.Request) {
		writeResult(w, telegram.User{ID: 1, IsBot: true, Username: "fm_test_bot"})
	})
	mux.HandleFunc("/bottest-token/sendMessage", func(w http.ResponseWriter, r *http.Request) {
		var msg sentMessage
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		f.mu.Lock()
		f.sent = append(f.sent, msg)
		f.mu.Unlock()
		writeResult(w, telegram.Message{MessageID: int64(len(f.sent))})
	})
	mux.HandleFunc("/bottest-token/editMessageText", func(w http.ResponseWriter, r *http.Request) {
		var msg sentMessage
		if err := json.NewDecoder(r.Body).Decode(&msg); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		msg.edited = true
		f.mu.Lock()
		f.sent = append(f.sent, msg)
		f.mu.Unlock()
		writeResult(w, telegram.Message{MessageID: msg.MessageID})
	})
	mux.HandleFunc("/bottest-token/setMyCommands", func(w http.ResponseWriter, r *http.Request) {
		var params struct {
			Commands []telegram.BotCommand `json:"commands"`
		}
		_ = json.NewDecoder(r.Body).Decode(&params)
		f.mu.Lock()
		f.commands = params.Commands
		f.mu.Unlock()
		writeResult(w, true)
	})
	mux.HandleFunc("/bottest-token/answerCallbackQuery", func(w http.ResponseWriter, r *http.Request) {
		var params struct {
			Text string `json:"text"`
		}
		_ = json.NewDecoder(r.Body).Decode(&params)
		f.mu.Lock()
		f.toasts = append(f.toasts, params.Text)
		f.mu.Unlock()
		writeResult(w, true)
	})

	f.server = httptest.NewServer(mux)
	t.Cleanup(f.server.Close)
	return f
}

func writeResult(w http.ResponseWriter, result any) {
	body, err := json.Marshal(result)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"ok":true,"result":` + string(body) + `}`))
}

func (f *fakeAPI) client(t *testing.T) *telegram.Client {
	t.Helper()
	client, err := telegram.New(telegram.Options{Token: "test-token", APIBase: f.server.URL})
	if err != nil {
		t.Fatalf("telegram.New: %v", err)
	}
	return client
}

func (f *fakeAPI) texts() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]string, len(f.sent))
	for i, m := range f.sent {
		out[i] = m.Text
	}
	return out
}

func (f *fakeAPI) lastMessage(t *testing.T) sentMessage {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.sent) == 0 {
		t.Fatal("the bot sent nothing")
	}
	return f.sent[len(f.sent)-1]
}

func (f *fakeAPI) last(t *testing.T) string {
	t.Helper()
	texts := f.texts()
	if len(texts) == 0 {
		t.Fatal("the bot sent nothing")
	}
	return texts[len(texts)-1]
}

type fakeStates struct {
	kind    string
	payload map[string]string
	cleared int
	set     int
}

func (f *fakeStates) UpsertChatState(
	_ context.Context, arg db.UpsertChatStateParams,
) (db.ChatState, error) {
	f.set++
	f.kind = arg.Kind
	f.payload = map[string]string{}
	if len(arg.Payload) > 0 {
		_ = json.Unmarshal(arg.Payload, &f.payload)
	}
	return db.ChatState{Bot: arg.Bot, Kind: arg.Kind, Payload: arg.Payload}, nil
}

func (f *fakeStates) GetChatState(
	_ context.Context, _ db.GetChatStateParams,
) (db.ChatState, error) {
	if f.kind == "" {
		return db.ChatState{}, pgx.ErrNoRows
	}
	body, _ := json.Marshal(f.payload)
	return db.ChatState{Kind: f.kind, Payload: body}, nil
}

func (f *fakeStates) ClearChatState(_ context.Context, _ db.ClearChatStateParams) (int64, error) {
	f.cleared++
	f.kind = ""
	f.payload = nil
	return 1, nil
}

type fakeSessions struct {
	linked   map[int64]*session.Session
	redeemed []string
	unlinked []int64
	expired  []int64
	err      error
	approved []string
	denied   []string
	decide   error
}

func newFakeSessions() *fakeSessions {
	return &fakeSessions{linked: map[int64]*session.Session{}}
}

func (f *fakeSessions) Session(_ context.Context, id int64) (*session.Session, error) {
	if f.err != nil {
		return nil, f.err
	}
	s, ok := f.linked[id]
	if !ok {
		return nil, session.ErrNotLinked
	}
	return s, nil
}

func (f *fakeSessions) Redeem(
	_ context.Context, linkToken string, from telegram.User, _ int64,
) (*session.Session, error) {
	if f.err != nil {
		return nil, f.err
	}
	f.redeemed = append(f.redeemed, linkToken)
	s := &session.Session{UserID: "user-1", AccessToken: "access-1"}
	f.linked[from.ID] = s
	return s, nil
}

func (f *fakeSessions) ExpireAccess(_ context.Context, id int64) error {
	f.expired = append(f.expired, id)
	return nil
}

func (f *fakeSessions) Unlink(_ context.Context, id int64) error {
	if _, ok := f.linked[id]; !ok {
		return session.ErrNotLinked
	}
	delete(f.linked, id)
	f.unlinked = append(f.unlinked, id)
	return nil
}

func (f *fakeSessions) ApproveLogin(_ context.Context, id int64, code string) error {
	if _, ok := f.linked[id]; !ok {
		return session.ErrNotLinked
	}
	if f.decide != nil {
		return f.decide
	}
	f.approved = append(f.approved, code)
	return nil
}

func (f *fakeSessions) DenyLogin(_ context.Context, id int64, code string) error {
	if _, ok := f.linked[id]; !ok {
		return session.ErrNotLinked
	}
	if f.decide != nil {
		return f.decide
	}
	f.denied = append(f.denied, code)
	return nil
}

func message(text string) telegram.Update {
	return telegram.Update{
		UpdateID: 1,
		Message: &telegram.Message{
			MessageID: 1,
			From:      &telegram.User{ID: 42, FirstName: "Ada", Username: "ada"},
			Chat:      telegram.Chat{ID: 42, Type: "private"},
			Text:      text,
		},
	}
}

func callback(data string, userID ...int64) telegram.Update {
	id := int64(42)
	if len(userID) > 0 {
		id = userID[0]
	}
	return telegram.Update{
		UpdateID: 2,
		CallbackQuery: &telegram.CallbackQuery{
			ID:   "cbq-1",
			From: telegram.User{ID: id, FirstName: "Ada", Username: "ada"},
			Data: data,
			Message: &telegram.Message{
				MessageID: 555,
				Chat:      telegram.Chat{ID: id, Type: "private"},
			},
		},
	}
}

func contains(t *testing.T, haystack, needle string) {
	t.Helper()
	if !strings.Contains(haystack, needle) {
		t.Fatalf("reply %q does not contain %q", haystack, needle)
	}
}
