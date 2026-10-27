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

	var reg struct{ UserID string `json:"userId"` }
	c.rpc("auth.v1.AuthService", "Register", map[string]any{"email": email, "password": password, "name": "E2E Tasks"}, &reg, "")
	var login struct{ AccessToken string `json:"accessToken"` }
	c.rpc("auth.v1.AuthService", "Login", map[string]any{"email": email, "password": password}, &login, "")
	var link struct{ Token string `json:"token"` }
	c.rpc("auth.v1.AuthService", "CreateLinkToken", map[string]any{"provider": "telegram"}, &link, login.AccessToken)

	// Create family
	var fam struct{ Family struct{ ID string `json:"id"` } `json:"family"` }
	c.rpcAt(familyURL, "family.v1.FamilyService", "CreateFamily", map[string]any{"name": "E2E Tasks Family"}, &fam, login.AccessToken)
	if fam.Family.ID == "" {
		t.Fatal("CreateFamily returned no id")
	}

	// Bootstrap finance (required for some bots)
	c.rpc("auth.v1.AuthService", "Login", map[string]any{"email": email, "password": password}, &login, "")
	var boot json.RawMessage
	c.rpcAt(financeURL, "finance.v1.FinanceService", "BootstrapHousehold", map[string]any{
		"baseCurrencyCode": "UAH", "timezone": "Europe/Kyiv", "seedDefaultTaxonomy": true,
	}, &boot, login.AccessToken)

	s := &session{client: &client{t: t, http: c.http}, bot: "tasks", user: tg}
	s.send("/start " + link.Token)
	evs := s.await("bot_message,bot_edit", 800*time.Millisecond)
	if !hasReply(evs, translations(i18n.LinkedTitle)) {
		t.Fatalf("link was not confirmed: %+v", evs)
	}

	// Test /add command
	s.send("/add Buy milk tomorrow 18:00")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /add", evs)
	if !hasReply(evs, translations(i18n.TasksAdded)) {
		t.Errorf("task not added: %+v", evs)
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

	// Find and press a Done button
	var lastMsg *message
	for _, e := range evs {
		if e.Message != nil {
			lastMsg = e.Message
		}
	}
	if lastMsg != nil && lastMsg.ReplyMarkup != nil {
		for _, row := range lastMsg.ReplyMarkup.InlineKeyboard {
			for _, btn := range row {
				if btn.CallbackData != "" && (btn.Text == "✅ Done" || btn.Text == "✅ Виконано") {
					id, ok := s.press(lastMsg.MessageID, btn.CallbackData)
					if !ok {
						continue
					}
					evs = s.await("callback_answer,bot_message,bot_edit", 700*time.Millisecond)
					answered := false
					for _, e := range evs {
						answered = answered || (e.Kind == "callback_answer" && e.CallbackQueryID == id)
					}
					if !answered {
						t.Errorf("callback query never answered")
					}
					checkReplies(t, "tasks /done → [Done]", evs)
					break
				}
			}
		}
	}

	// Test /remind command
	s.send("/remind")
	evs = s.await("bot_message", 700*time.Millisecond)
	checkReplies(t, "tasks /remind", evs)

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

func TestTasksReminderButtons(t *testing.T) {
	// This test requires the tasks service to have due reminders
	// which is hard to set up in e2e without direct database access.
	// The reminder flow is tested via unit tests.
	t.Skip("requires tasks service with due reminders")
}

func TestTasksDigest(t *testing.T) {
	// This test requires waiting for 08:00 or mocking the scheduler
	// which is hard in e2e. The digest flow is tested via unit tests.
	t.Skip("requires scheduler at 08:00")
}