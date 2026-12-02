package bot

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/services/telegram/internal/bot/bottest"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
)

func TestFriendlyExplainsMissingFamily(t *testing.T) {
	err := fmt.Errorf("balance: %w",
		connect.NewError(connect.CodeFailedPrecondition, errors.New("caller belongs to no family")))
	if got, want := friendly(i18n.EN, err), i18n.T(i18n.EN, i18n.NoFamily); got != want {
		t.Fatalf("friendly = %q, want %q", got, want)
	}
}

func TestFriendlyFallsBackForOtherPreconditions(t *testing.T) {
	err := connect.NewError(connect.CodeFailedPrecondition, errors.New("account archived"))
	if got, want := friendly(i18n.EN, err), i18n.T(i18n.EN, i18n.Failed); got != want {
		t.Fatalf("friendly = %q, want %q", got, want)
	}
}

func TestFriendlyKeepsInputErrors(t *testing.T) {
	if got := friendly(i18n.EN, Invalid("amount %q is not a number", "x")); got != `amount "x" is not a number` {
		t.Fatalf("friendly = %q", got)
	}
}

func noFamily() error {
	return connect.NewError(connect.CodeFailedPrecondition, errors.New("caller belongs to no family"))
}

func TestNoFamilyRenewsTheTokenAndRetriesOnce(t *testing.T) {
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
	calls := 0
	b := New(Options{
		Name: "finance", Intro: "test bot", API: api.Client(t), Sessions: sessions, States: &bottest.States{},
		Commands: []Command{{Name: "balance", Help: "balance", Run: func(ctx context.Context, c *Context) error {
			calls++
			if calls == 1 {
				return noFamily()
			}
			return c.Reply(ctx, "balance ok")
		}}},
	})

	b.Handle(context.Background(), bottest.Message("/balance"))

	if calls != 2 || len(sessions.Expired) != 1 {
		t.Fatalf("calls = %d, expired = %v; want one retry after expiring the token", calls, sessions.Expired)
	}
	bottest.Contains(t, api.Last(t), "balance ok")
}

func TestNoFamilyAfterRetryExplainsWhatToDo(t *testing.T) {
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1"}
	b := New(Options{
		Name: "finance", Intro: "test bot", API: api.Client(t), Sessions: sessions, States: &bottest.States{},
		Commands: []Command{{Name: "balance", Help: "balance", Run: func(context.Context, *Context) error {
			return noFamily()
		}}},
	})

	b.Handle(context.Background(), bottest.Message("/balance"))

	bottest.Contains(t, api.Last(t), i18n.T(i18n.Default, i18n.NoFamily))
}

func TestLinkingWithoutAFamilyConfirmsTheLinkAndExplains(t *testing.T) {
	api := bottest.NewAPI(t)
	sessions := bottest.NewSessions()
	b := New(Options{
		Name: "finance", Intro: "test bot", API: api.Client(t), Sessions: sessions, States: &bottest.States{},
		Home: func(context.Context, *Context) (string, Keyboard, error) { return "", nil, noFamily() },
	})

	b.Handle(context.Background(), bottest.Message("/start link-token-abc"))

	reply := api.Last(t)
	bottest.Contains(t, reply, i18n.T(i18n.Default, i18n.LinkedTitle))
	bottest.Contains(t, reply, Esc(i18n.T(i18n.Default, i18n.NoFamily)))
	if len(sessions.Redeemed) != 1 {
		t.Fatalf("redeemed %v; the link token must be spent exactly once", sessions.Redeemed)
	}
}

func TestFriendlyExplainsUnfinishedSetup(t *testing.T) {
	err := connect.NewError(connect.CodeFailedPrecondition, errors.New("household finance is not set up yet"))
	if got, want := friendly(i18n.EN, err), i18n.T(i18n.EN, i18n.NotSetUp); got != want {
		t.Fatalf("friendly = %q, want %q", got, want)
	}
}

func TestFriendlyReadsTheReasonRatherThanTheMessage(t *testing.T) {
	for reason, key := range map[string]i18n.Key{
		rpc.ReasonNoFamily:        i18n.NoFamily,
		rpc.ReasonFinanceNotSetUp: i18n.NotSetUp,
		rpc.ReasonTasksNotSetUp:   i18n.NotSetUp,
		rpc.ReasonSystemCategory:  i18n.Failed,
	} {
		err := rpc.NewError(connect.CodeFailedPrecondition, reason, errors.New("any wording"), nil)
		if got, want := friendly(i18n.EN, err), i18n.T(i18n.EN, key); got != want {
			t.Errorf("%s: friendly = %q, want %q", reason, got, want)
		}
	}
}
