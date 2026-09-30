//go:build e2e

package e2e

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/nnc/family-manager/services/telegram/internal/i18n"
)

func TestTasksBot(t *testing.T) {
	c := &client{t: t, http: &http.Client{Timeout: 30 * time.Second}}
	if code := c.do("POST", emuURL+"/_emu/reset", nil, nil, nil); code != 200 {
		t.Fatalf("reset emulator at %s: %d", emuURL, code)
	}

	// Wait for tasks bot to register
	deadline := time.Now().Add(30 * time.Second)
	var info struct {
		Commands []struct {
			Command string `json:"command"`
		} `json:"commands"`
	}
	for {
		c.do("GET", emuURL+"/_emu/bots/tasks", nil, &info, nil)
		if len(info.Commands) > 0 || time.Now().After(deadline) {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if len(info.Commands) == 0 {
		t.Fatal("tasks bot never registered its command menu")
	}

	// Create test user and link
	tg := tgUser{ID: 700000000 + rand.Int64N(99999999), FirstName: "E2E", Lang: "en"}
	email := fmt.Sprintf("e2e-tasks-%d@example.test", tg.ID)
	password := "e2e-password-123"

	var reg struct {
		UserID string `json:"userId"`
	}
	c.rpc("auth.v1.AuthService", "Register", map[string]any{"email": email, "password": password, "name": "E2E Tasks"}, &reg, "")
	var login struct {
		AccessToken string `json:"accessToken"`
	}
	c.rpc("auth.v1.AuthService", "Login", map[string]any{"email": email, "password": password}, &login, "")
	var link struct {
		Token string `json:"token"`
	}
	c.rpc("auth.v1.AuthService", "CreateLinkToken", map[string]any{"provider": "telegram"}, &link, login.AccessToken)

	// Create family
	var fam struct {
		Family struct {
			ID string `json:"id"`
		} `json:"family"`
	}
	c.rpcAt(familyURL, "family.v1.FamilyService", "CreateFamily", map[string]any{"name": "E2E Tasks Family"}, &fam, login.AccessToken)
	if fam.Family.ID == "" {
		t.Fatal("CreateFamily returned no id")
	}

	c.rpc("auth.v1.AuthService", "Login", map[string]any{"email": email, "password": password}, &login, "")
	var settings json.RawMessage
	c.rpcAt(tasksURL, "tasks.v1.TasksService", "GetFamilySettings", map[string]any{
		"deviceTimezone": "Europe/Kyiv",
	}, &settings, login.AccessToken)
	c.rpcAt(tasksURL, "tasks.v1.TasksService", "SetFamilySettings", map[string]any{
		"timezone": "America/Los_Angeles",
	}, &settings, login.AccessToken)

	yesterday := time.Now().In(mustLocation(t, "America/Los_Angeles")).AddDate(0, 0, -1).Format("2006-01-02")
	for _, title := range []string{"E2E reminder snooze", "E2E reminder done"} {
		var created struct {
			Task json.RawMessage `json:"task"`
		}
		c.rpcAt(tasksURL, "tasks.v1.TasksService", "CreateTask", map[string]any{
			"title": title, "dueOn": yesterday, "dueTime": "09:00",
		}, &created, login.AccessToken)
	}

	s := &session{client: &client{t: t, http: c.http}, bot: "tasks", user: tg}
	s.send("/start " + link.Token)
	evs := s.await("bot_message,bot_edit", 200*time.Millisecond)
	if !hasReply(evs, translations(i18n.LinkedTitle)) {
		t.Fatalf("link was not confirmed: %+v", evs)
	}

	s.send("/remind")
	evs = s.await("bot_message", 200*time.Millisecond)
	checkReplies(t, "tasks /remind", evs)
	lastMsg := lastMessage(evs)
	if lastMsg == nil || lastMsg.ReplyMarkup == nil {
		t.Fatalf("tasks /remind did not show reminder buttons: %q", plain(lastMsg))
	}
	snoozeRow, _, snoozeData, ok := findButtonRow(lastMsg, -1, translations(i18n.TasksButtonHour)...)
	if !ok {
		t.Fatalf("tasks /remind did not show a Snooze button: %+v", lastMsg)
	}
	pressAndCheck(t, s, lastMsg, snoozeData, "tasks /remind → [Snooze]")
	_, _, doneData, ok := findButtonRow(lastMsg, snoozeRow, translations(i18n.TasksButtonDone)...)
	if !ok {
		t.Fatalf("tasks /remind did not show a Done button for another reminder: %+v", lastMsg)
	}
	pressAndCheck(t, s, lastMsg, doneData, "tasks /remind → [Done]")

	// Test /add command
	s.send("/add Buy milk tomorrow 18:00")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /add", evs)
	if !hasReply(evs, formattedTranslations(i18n.TasksAdded, "Buy milk")) {
		t.Errorf("task not added: %q", plain(lastMessage(evs)))
	}

	// Test /today command
	s.send("/today")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /today", evs)

	// Test /mine command
	s.send("/mine")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /mine", evs)

	// Test /done command - should show keyboard with tasks
	s.send("/done")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /done", evs)

	lastMsg = lastMessage(evs)
	label, data, ok := findButton(lastMsg, translations(i18n.TasksButtonDone)...)
	if !ok {
		t.Fatal("tasks /done did not show a Done button")
	}
	pressAndCheck(t, s, lastMsg, data, "tasks /done → ["+label+"]")

	s.send("/digest")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /digest", evs)
	if !hasReply(evs, translations(i18n.TasksDigestTitle, i18n.TasksDigestEmpty)) {
		t.Errorf("tasks /digest returned no digest response: %+v", evs)
	}

	// Test bot API errors
	var calls []call
	c.do("GET", emuURL+"/_emu/bots/tasks/calls", nil, &calls, nil)
	for _, cl := range calls {
		if cl.Status == 200 || strings.Contains(cl.Error, "message is not modified") {
			continue
		}
		if strings.EqualFold(cl.Method, "getUpdates") && cl.Status == http.StatusConflict {
			continue
		}
		t.Errorf("tasks: %s -> %d %s", cl.Method, cl.Status, cl.Error)
	}
}

func mustLocation(t *testing.T, name string) *time.Location {
	t.Helper()
	loc, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	return loc
}

func lastMessage(evs []event) *message {
	for i := len(evs) - 1; i >= 0; i-- {
		if evs[i].Message != nil {
			return evs[i].Message
		}
	}
	return nil
}

func findButton(m *message, labels ...string) (string, string, bool) {
	if m == nil || m.ReplyMarkup == nil {
		return "", "", false
	}
	for _, row := range m.ReplyMarkup.InlineKeyboard {
		for _, btn := range row {
			for _, label := range labels {
				if strings.HasPrefix(btn.Text, label) && btn.CallbackData != "" {
					return btn.Text, btn.CallbackData, true
				}
			}
		}
	}
	return "", "", false
}

func findButtonRow(m *message, except int, labels ...string) (int, string, string, bool) {
	if m == nil || m.ReplyMarkup == nil {
		return 0, "", "", false
	}
	for rowIndex, row := range m.ReplyMarkup.InlineKeyboard {
		if rowIndex == except {
			continue
		}
		for _, btn := range row {
			for _, label := range labels {
				if strings.HasPrefix(btn.Text, label) && btn.CallbackData != "" {
					return rowIndex, btn.Text, btn.CallbackData, true
				}
			}
		}
	}
	return 0, "", "", false
}

func formattedTranslations(key i18n.Key, args ...any) []string {
	out := make([]string, 0, len(i18n.Supported))
	for _, loc := range i18n.Supported {
		out = append(out, i18n.T(loc, key, args...))
	}
	return out
}

func pressAndCheck(t *testing.T, s *session, m *message, data, step string) {
	t.Helper()
	id, ok := s.press(m.MessageID, data)
	if !ok {
		t.Fatalf("%s: could not press button", step)
	}
	evs := s.await("callback_answer,bot_message,bot_edit", 700*time.Millisecond)
	answered := false
	for _, e := range evs {
		answered = answered || (e.Kind == "callback_answer" && e.CallbackQueryID == id)
	}
	if !answered {
		t.Errorf("%s: callback query never answered", step)
	}
	checkReplies(t, step, evs)
}
