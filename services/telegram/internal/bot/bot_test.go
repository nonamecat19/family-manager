package bot

import (
	"context"
	"strings"
	"testing"

	"github.com/nnc/family-manager/services/telegram/internal/bot/bottest"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"

	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

type fixture struct {
	bot      *Bot
	api      *bottest.API
	sessions *bottest.Sessions
	states   *bottest.States
	prefs    *fakePrefs
	ran      []string
}

func newFixture(t *testing.T, commands ...Command) *fixture {
	t.Helper()
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	states := &bottest.States{}
	prefs := &fakePrefs{locale: "uk"}
	f := &fixture{api: api, sessions: sessions, states: states, prefs: prefs}

	if len(commands) == 0 {
		commands = []Command{{
			Name: "ping",
			Help: "answer pong",
			Run: func(ctx context.Context, c *Context) error {
				f.ran = append(f.ran, "ping")
				return c.Reply(ctx, "pong for "+c.UserID())
			},
		}}
	}

	f.bot = New(Options{
		Name:     "finance",
		Intro:    "test bot",
		API:      api.Client(t),
		Sessions: sessions,
		States:   states,
		Prefs:    prefs,
		Commands: commands,
		Callbacks: []Callback{{Prefix: "ping", Run: func(ctx context.Context, c *Context) error {
			f.ran = append(f.ran, "cb:"+c.Payload())
			return c.Show(ctx, "pong panel", Keyboard{Row(Data("‹ Menu", "home"))})
		}}},
		Home: func(ctx context.Context, c *Context) (string, Keyboard, error) {
			return "home panel", Keyboard{Row(Data("Ping", "ping:1"))}, nil
		},
	})
	return f
}

func TestConnectLearnsTheUsername(t *testing.T) {
	f := newFixture(t)

	if err := f.bot.Connect(context.Background()); err != nil {
		t.Fatalf("Connect: %v", err)
	}
	if f.bot.Username() != "fm_test_bot" {
		t.Fatalf("username = %q", f.bot.Username())
	}
}

func TestUnknownCommandPointsAtHelp(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/nonsense"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.Unknown))
}

func TestHelpListsTheMenuCommand(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/help"))

	bottest.Contains(t, f.api.Last(t), "/menu")
}

func TestHelpListsEveryCommand(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/help"))

	reply := f.api.Last(t)
	for _, want := range []string{"/ping", "/menu", "/unlink", "test bot"} {
		bottest.Contains(t, reply, want)
	}
	if strings.Contains(reply, "/start") {
		t.Fatalf("help advertises /start, which only arrives through a deep link: %q", reply)
	}
}

func TestPrivateCommandRequiresALink(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/ping"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LinkTitle))
	if len(f.ran) != 0 {
		t.Fatal("the command ran without a session")
	}
}

func TestLinkedCommandSeesTheSession(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/ping"))

	bottest.Contains(t, f.api.Last(t), "pong for user-1")
}

func TestStartWithAPayloadRedeemsIt(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/start link-token-abc"))

	if len(f.sessions.Redeemed) != 1 || f.sessions.Redeemed[0] != "link-token-abc" {
		t.Fatalf("redeemed = %v", f.sessions.Redeemed)
	}
	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LinkedTitle))
}

func TestStartLeavesTheChatSignedInForTheHomePanel(t *testing.T) {
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	var sawToken string

	b := New(Options{
		Name: "finance", Intro: "test bot", API: api.Client(t), Sessions: sessions,
		States: &bottest.States{},
		Home: func(ctx context.Context, c *Context) (string, Keyboard, error) {
			if c.Session() == nil {
				return "", nil, errBoom
			}
			sawToken = c.Session().AccessToken
			return "home panel", Keyboard{Row(Data("Ping", "ping:1"))}, nil
		},
	})

	b.Handle(context.Background(), bottest.Message("/start link-token-abc"))

	reply := api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.LinkedTitle))
	bottest.Contains(t, reply, "home panel")
	if sawToken != "access-1" {
		t.Fatalf("home panel ran without the freshly redeemed session (token %q)", sawToken)
	}
}

func TestStartWhenAlreadyLinkedShowsTheHomePanel(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}

	f.bot.Handle(context.Background(), bottest.Message("/start"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.LinkedAlready))
	bottest.Contains(t, reply, "home panel")
}

func TestStartWithAStaleTokenAsksForAFreshOne(t *testing.T) {
	f := newFixture(t)
	f.sessions.Err = session.ErrLinkAgain

	f.bot.Handle(context.Background(), bottest.Message("/start stale"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LinkSpentAgain))
}

func TestUnlinkRevokesTheSession(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Message("/unlink"))

	if len(f.sessions.Unlinked) != 1 {
		t.Fatal("unlink did not reach the store")
	}
	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.Unlinked))
}

func TestUnlinkWithoutALinkIsHarmless(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/unlink"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.UnlinkNothing))
}

func TestCommandNameIgnoresTheBotSuffix(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Message("/ping@fm_test_bot"))

	bottest.Contains(t, f.api.Last(t), "pong")
}

func TestInputErrorsAreShownToTheUser(t *testing.T) {
	f := newFixture(t, Command{
		Name:   "boom",
		Help:   "fail on purpose",
		Public: true,
		Run: func(context.Context, *Context) error {
			return Invalid("I need an amount: /boom 12")
		},
	})

	f.bot.Handle(context.Background(), bottest.Message("/boom"))

	bottest.Contains(t, f.api.Last(t), "I need an amount")
}

func TestInternalErrorsStayOpaque(t *testing.T) {
	f := newFixture(t, Command{
		Name:   "boom",
		Help:   "fail on purpose",
		Public: true,
		Run:    func(context.Context, *Context) error { return errBoom },
	})

	f.bot.Handle(context.Background(), bottest.Message("/boom"))

	reply := f.api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.Failed))
	if got := reply; got == errBoom.Error() {
		t.Fatal("the raw error reached the user")
	}
}

func TestConnectPublishesTheCommandMenu(t *testing.T) {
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
	for _, want := range []string{"ping", "help", "menu", "unlink"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("command menu %q is missing %q", joined, want)
		}
	}
	if strings.Contains(joined, "start") {
		t.Fatalf("hidden command leaked into the menu: %q", joined)
	}
}

func TestMenuRendersTheHomePanel(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Message("/menu"))

	msg := f.api.LastMessage(t)
	bottest.Contains(t, msg.Text, "home panel")
	if msg.ParseMode != "HTML" {
		t.Fatalf("parse mode = %q, want HTML", msg.ParseMode)
	}
	if got := f.api.Buttons(t); len(got) != 1 || got[0] != "Ping=ping:1" {
		t.Fatalf("buttons = %v", got)
	}
}

func TestCallbackEditsTheMessageInPlace(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Callback("ping:7"))

	msg := f.api.LastMessage(t)
	if !msg.Edited {
		t.Fatal("the callback sent a new message instead of editing")
	}
	if msg.MessageID != 555 {
		t.Fatalf("edited message id = %d, want 555", msg.MessageID)
	}
	bottest.Contains(t, msg.Text, "pong panel")
	if len(f.ran) != 1 || f.ran[0] != "cb:7" {
		t.Fatalf("handler saw %v, want the payload 7", f.ran)
	}
}

func TestCallbackIsAlwaysAnswered(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Callback("ping:1"))

	f.api.Mu.Lock()
	defer f.api.Mu.Unlock()
	if len(f.api.Toasts) == 0 {
		t.Fatal("the spinner was left running: no answerCallbackQuery")
	}
}

func TestStaleCallbackIsExplained(t *testing.T) {
	f := newFixture(t)
	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}

	f.bot.Handle(context.Background(), bottest.Callback("gone:1"))

	if got := f.api.LastToast(t); !strings.Contains(got, i18n.T(i18n.Default, i18n.StaleButton)) {
		t.Fatalf("toast = %q", got)
	}
}

func TestCallbackFromAnUnlinkedChatIsRefused(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Callback("ping:1"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LinkTitle))
	if len(f.ran) != 0 {
		t.Fatal("the callback ran without a session")
	}
}

func TestFreeTextGoesToTheTextHandler(t *testing.T) {
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	sessions.Linked[42] = &session.Session{UserID: "user-1"}
	var seen string

	b := New(Options{
		Name: "finance", Intro: "test bot", API: api.Client(t), Sessions: sessions,
		States: &bottest.States{},
		OnText: func(ctx context.Context, c *Context) error {
			seen = c.Args
			return c.Reply(ctx, "got it")
		},
	})

	b.Handle(context.Background(), bottest.Message("250 groceries"))

	if seen != "250 groceries" {
		t.Fatalf("text handler saw %q", seen)
	}
	bottest.Contains(t, api.Last(t), "got it")
}

func TestStateIsStoredAndCleared(t *testing.T) {
	f := newFixture(t, Command{
		Name: "arm", Help: "arm a flow", Public: true,
		Run: func(ctx context.Context, c *Context) error {
			if err := c.SetState(ctx, "await", map[string]string{"category": "Groceries"}); err != nil {
				return err
			}
			return c.Reply(ctx, "armed")
		},
	})

	f.bot.Handle(context.Background(), bottest.Message("/arm"))
	if f.states.Kind != "await" || f.states.Payload["category"] != "Groceries" {
		t.Fatalf("state = %q %v", f.states.Kind, f.states.Payload)
	}

	f.sessions.Linked[42] = &session.Session{UserID: "user-1"}
	f.bot.Handle(context.Background(), bottest.Message("/menu"))
	if f.states.Kind != "" {
		t.Fatal("running a command left the pending flow armed")
	}
}

func TestHTMLIsEscapedInHelp(t *testing.T) {
	api := bottest.NewAPI(t)
	b := New(Options{
		Name: "finance", Intro: "bread & butter <budget>", API: api.Client(t),
		Sessions: bottest.NewSessions(), States: &bottest.States{},
	})

	b.Handle(context.Background(), bottest.Message("/help"))

	text := api.Last(t)
	if strings.Contains(text, "<budget>") {
		t.Fatalf("unescaped angle brackets reached telegram: %q", text)
	}
	bottest.Contains(t, text, "&amp; butter &lt;budget&gt;")
}

func TestBotsIgnoreOtherBotsAndEmptyText(t *testing.T) {
	f := newFixture(t)

	update := bottest.Message("/ping")
	update.Message.From.IsBot = true
	f.bot.Handle(context.Background(), update)

	f.bot.Handle(context.Background(), bottest.Message("   "))
	f.bot.Handle(context.Background(), telegram.Update{UpdateID: 7})

	if texts := f.api.Texts(); len(texts) != 0 {
		t.Fatalf("sent %v, want nothing", texts)
	}
}

func TestLongRepliesAreSplit(t *testing.T) {
	long := make([]byte, 0, maxMessageRunes*2)
	for i := 0; i < maxMessageRunes*2; i++ {
		long = append(long, 'a')
	}

	f := newFixture(t, Command{
		Name:   "long",
		Help:   "send a wall of text",
		Public: true,
		Run: func(ctx context.Context, c *Context) error {
			return c.Reply(ctx, string(long))
		},
	})

	f.bot.Handle(context.Background(), bottest.Message("/long"))

	if got := len(f.api.Texts()); got < 2 {
		t.Fatalf("sent %d messages, want the text split", got)
	}
}
