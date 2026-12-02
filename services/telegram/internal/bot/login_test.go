package bot

import (
	"context"
	"testing"

	"github.com/nnc/family-manager/services/telegram/internal/bot/bottest"
	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/session"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

func (f *fixture) linkAda() {
	f.sessions.Linked[42] = &session.Session{UserID: "user-1", AccessToken: "access-1", Locale: "en"}
}

func TestStartLoginAsksForConfirmation(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), bottest.Message("/start login_bcdfghjk"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginConfirm))
	bottest.Contains(t, f.api.Last(t), "BCDF-GHJK")
	buttons := f.api.Buttons(t)
	want := []string{
		i18n.T(i18n.EN, i18n.LoginApprove) + "=login:ok:BCDFGHJK:42",
		i18n.T(i18n.EN, i18n.LoginDeny) + "=login:no:BCDFGHJK:42",
	}
	if len(buttons) != 2 || buttons[0] != want[0] || buttons[1] != want[1] {
		t.Fatalf("buttons = %v, want %v", buttons, want)
	}
	if len(f.sessions.Approved) != 0 || len(f.sessions.Redeemed) != 0 {
		t.Fatal("the deep link alone approved or redeemed something")
	}
}

func TestStartLoginFromAnUnlinkedAccountSaysLinkFirst(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/start login_BCDFGHJK"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LoginNotLinked))
	if len(f.sessions.Redeemed) != 0 {
		t.Fatal("a login payload was redeemed as a link token")
	}
}

func TestStartLoginWithAMalformedCodeIsExpired(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), bottest.Message("/start login_short"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginExpired))
	if f.api.LastMessage(t).ReplyMarkup != nil {
		t.Fatal("a malformed code still offered buttons")
	}
}

func TestApproveButtonApprovesAsTheLinkedUser(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK:42"))

	if len(f.sessions.Approved) != 1 || f.sessions.Approved[0] != "BCDFGHJK" {
		t.Fatalf("approved = %v", f.sessions.Approved)
	}
	msg := f.api.LastMessage(t)
	if !msg.Edited {
		t.Fatal("the confirmation was not replaced in place")
	}
	bottest.Contains(t, msg.Text, i18n.T(i18n.EN, i18n.LoginApproved))
	if msg.ReplyMarkup != nil {
		t.Fatal("the decided prompt kept its buttons")
	}
}

func TestDenyButtonDenies(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), bottest.Callback("login:no:BCDFGHJK:42"))

	if len(f.sessions.Denied) != 1 || len(f.sessions.Approved) != 0 {
		t.Fatalf("denied = %v approved = %v", f.sessions.Denied, f.sessions.Approved)
	}
	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginDenied))
}

func TestApproveAnExpiredCodeExplains(t *testing.T) {
	f := newFixture(t)
	f.linkAda()
	f.sessions.Decide = session.ErrLoginExpired

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK:42"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginExpired))
}

func TestApproveWhenThrottledExplains(t *testing.T) {
	f := newFixture(t)
	f.linkAda()
	f.sessions.Decide = session.ErrLoginThrottled

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK:42"))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginThrottled))
}

func TestApproveFromAnUnlinkedChatIsRefused(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK:42"))

	if len(f.sessions.Approved) != 0 {
		t.Fatal("an unlinked chat approved a login")
	}
	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.Default, i18n.LinkTitle))
}

func TestStartWithALinkTokenStillRedeems(t *testing.T) {
	f := newFixture(t)

	f.bot.Handle(context.Background(), bottest.Message("/start loginless-token"))

	if len(f.sessions.Redeemed) != 1 || f.sessions.Redeemed[0] != "loginless-token" {
		t.Fatalf("redeemed = %v", f.sessions.Redeemed)
	}
}

func inGroup(u telegram.Update) telegram.Update {
	group := telegram.Chat{ID: -100777, Type: "supergroup", Title: "Family"}
	if u.Message != nil {
		u.Message.Chat = group
	}
	if u.CallbackQuery != nil && u.CallbackQuery.Message != nil {
		u.CallbackQuery.Message.Chat = group
	}
	return u
}

func TestStartLoginInAGroupIsRefused(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), inGroup(bottest.Message("/start login_BCDFGHJK")))

	bottest.Contains(t, f.api.Last(t), i18n.T(i18n.EN, i18n.LoginPrivateOnly))
	if f.api.LastMessage(t).ReplyMarkup != nil {
		t.Fatal("a group chat was offered sign-in buttons")
	}
}

func TestApproveButtonPressedInAGroupIsRefused(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), inGroup(bottest.Callback("login:ok:BCDFGHJK:42")))

	if len(f.sessions.Approved) != 0 {
		t.Fatalf("a group press approved %v", f.sessions.Approved)
	}
	if got := f.api.LastToast(t); got != i18n.T(i18n.EN, i18n.LoginPrivateOnly) {
		t.Fatalf("answer = %q", got)
	}
}

func TestApproveButtonPressedBySomeoneElseIsRefused(t *testing.T) {
	f := newFixture(t)
	f.linkAda()
	f.sessions.Linked[7] = &session.Session{UserID: "user-2", AccessToken: "access-2", Locale: "en"}

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK:42", 7))
	f.bot.Handle(context.Background(), bottest.Callback("login:no:BCDFGHJK:42", 7))

	if len(f.sessions.Approved) != 0 || len(f.sessions.Denied) != 0 {
		t.Fatalf("a foreign press decided: approved %v denied %v", f.sessions.Approved, f.sessions.Denied)
	}
	if got := f.api.LastToast(t); got != i18n.T(i18n.EN, i18n.StaleButton) {
		t.Fatalf("answer = %q", got)
	}
}

func TestApproveButtonWithoutAnOwnerIsStale(t *testing.T) {
	f := newFixture(t)
	f.linkAda()

	f.bot.Handle(context.Background(), bottest.Callback("login:ok:BCDFGHJK"))

	if len(f.sessions.Approved) != 0 {
		t.Fatal("an unbound button approved a login")
	}
}
