//go:build e2e

package e2e

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var (
	authURL    = envOr("AUTH_URL", "http://localhost:8081")
	familyURL  = envOr("FAMILY_URL", "http://localhost:8082")
	financeURL = envOr("FINANCE_URL", "http://localhost:8083")
	captureURL = envOr("CAPTURE_URL", "http://localhost:8089")
)

const (
	monobankPackage   = "com.ftband.mono"
	privatBankPackage = "ua.privatbank.ap24"
	password          = "e2e-password-123"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

type client struct {
	t    *testing.T
	http *http.Client
}

func (c *client) call(base, service, method, token string, body map[string]any) (int, json.RawMessage) {
	c.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		c.t.Fatal(err)
	}
	req, err := http.NewRequest("POST", fmt.Sprintf("%s/%s/%s", base, service, method), bytes.NewReader(raw))
	if err != nil {
		c.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.t.Fatalf("%s/%s: %v", service, method, err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, out
}

func (c *client) rpc(base, service, method, token string, body map[string]any, out any) {
	c.t.Helper()
	code, raw := c.call(base, service, method, token, body)
	if code != http.StatusOK {
		c.t.Fatalf("%s/%s: %d %s", service, method, code, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			c.t.Fatalf("%s/%s: decode %q: %v", service, method, raw, err)
		}
	}
}

type member struct {
	email string
	token string
}

func (c *client) register(name string) *member {
	c.t.Helper()
	m := &member{email: fmt.Sprintf("e2e-capture-%d-%s@example.test", rand.Int64N(1<<40), name)}
	c.rpc(authURL, "auth.v1.AuthService", "Register", "", map[string]any{"email": m.email, "password": password, "name": "E2E " + name}, nil)
	c.login(m)
	return m
}

func (c *client) login(m *member) {
	c.t.Helper()
	var out struct {
		AccessToken string `json:"accessToken"`
	}
	c.rpc(authURL, "auth.v1.AuthService", "Login", "", map[string]any{"email": m.email, "password": password}, &out)
	if out.AccessToken == "" {
		c.t.Fatal("login returned no access token")
	}
	m.token = out.AccessToken
}

func (c *client) awaitMembership(m *member) {
	c.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for {
		code, raw := c.call(captureURL, "capture.v1.CaptureService", "GetCaptureSettings", m.token, map[string]any{})
		if code == http.StatusOK {
			return
		}
		if time.Now().After(deadline) {
			c.t.Fatalf("capture never saw the membership: %d %s", code, raw)
		}
		time.Sleep(250 * time.Millisecond)
	}
}

func fixture(t *testing.T, rel string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "internal", "parser", "testdata", rel))
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimSpace(string(raw))
}

type minor string

func (m *minor) UnmarshalJSON(b []byte) error {
	*m = minor(strings.Trim(string(b), `"`))
	return nil
}

type suggestion struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	Amount struct {
		AmountMinor  minor  `json:"amountMinor"`
		CurrencyCode string `json:"currencyCode"`
	} `json:"amount"`
	Direction string `json:"direction"`
	Merchant  string `json:"merchant"`
	CardHint  string `json:"cardHint"`
	ParserID  string `json:"parserId"`
}

type listSuggestions struct {
	Suggestions  []suggestion `json:"suggestions"`
	PendingCount int          `json:"pendingCount"`
}

type submitResults struct {
	Results []struct {
		NotificationKey string `json:"notificationKey"`
		Result          string `json:"result"`
		NotificationID  string `json:"notificationId"`
		SuggestionID    string `json:"suggestionId"`
	} `json:"results"`
}

func TestCaptureToFinance(t *testing.T) {
	c := &client{t: t, http: &http.Client{Timeout: 30 * time.Second}}

	owner := c.register("owner")
	var fam struct {
		Family struct {
			ID string `json:"id"`
		} `json:"family"`
	}
	c.rpc(familyURL, "family.v1.FamilyService", "CreateFamily", owner.token, map[string]any{"name": "E2E Capture Family"}, &fam)
	if fam.Family.ID == "" {
		t.Fatal("CreateFamily returned no id")
	}
	c.login(owner)
	c.awaitMembership(owner)

	c.rpc(financeURL, "finance.v1.FinanceService", "BootstrapHousehold", owner.token, map[string]any{
		"baseCurrencyCode": "UAH", "timezone": "Europe/Kyiv", "seedDefaultTaxonomy": true,
	}, nil)
	var acc struct {
		Account struct {
			ID string `json:"id"`
		} `json:"account"`
	}
	c.rpc(financeURL, "finance.v1.FinanceService", "CreateAccount", owner.token, map[string]any{
		"name": "E2E Card", "kind": "ACCOUNT_KIND_CARD", "visibility": "ACCOUNT_VISIBILITY_FAMILY",
		"currencyCode": "UAH", "openingBalance": map[string]any{"amountMinor": "0", "currencyCode": "UAH"},
	}, &acc)
	if acc.Account.ID == "" {
		t.Fatal("CreateAccount returned no id")
	}
	var tree struct {
		Groups []struct {
			Categories []struct {
				ID   string `json:"id"`
				Kind string `json:"kind"`
			} `json:"categories"`
		} `json:"groups"`
	}
	c.rpc(financeURL, "finance.v1.FinanceService", "ListCategoryTree", owner.token, map[string]any{}, &tree)
	categoryID := ""
	for _, g := range tree.Groups {
		for _, cat := range g.Categories {
			if cat.Kind == "TRANSACTION_KIND_EXPENSE" && categoryID == "" {
				categoryID = cat.ID
			}
		}
	}
	if categoryID == "" {
		t.Fatalf("no expense category in seeded taxonomy: %+v", tree)
	}

	device := fmt.Sprintf("e2e-device-%d", rand.Int64N(1<<40))
	batch := func(prefix string) []any {
		return []any{
			map[string]any{"deviceId": device, "notificationKey": prefix + "-mono", "packageName": monobankPackage, "title": "", "text": fixture(t, "monobank/uk_purchase.txt")},
			map[string]any{"deviceId": device, "notificationKey": prefix + "-privat", "packageName": privatBankPackage, "title": "", "text": fixture(t, "privatbank/uk_purchase.txt")},
		}
	}
	prefix := fmt.Sprintf("k%d", rand.Int64N(1<<40))

	var disabled submitResults
	c.rpc(captureURL, "capture.v1.CaptureService", "SubmitNotifications", owner.token, map[string]any{"notifications": batch(prefix + "-pre")}, &disabled)
	for _, r := range disabled.Results {
		if r.Result != "SUBMIT_RESULT_REJECTED" {
			t.Fatalf("submit before enabling capture was not rejected: %+v", disabled)
		}
	}

	var settings struct {
		Settings struct {
			Enabled bool `json:"enabled"`
		} `json:"settings"`
	}
	c.rpc(captureURL, "capture.v1.CaptureService", "SetCaptureSettings", owner.token, map[string]any{
		"enabled": true, "allowedPackages": []string{monobankPackage, privatBankPackage},
	}, &settings)
	if !settings.Settings.Enabled {
		t.Fatalf("capture not enabled: %+v", settings)
	}

	var first, second submitResults
	c.rpc(captureURL, "capture.v1.CaptureService", "SubmitNotifications", owner.token, map[string]any{"notifications": batch(prefix)}, &first)
	if len(first.Results) != 2 {
		t.Fatalf("first submit: %+v", first)
	}
	for _, r := range first.Results {
		if r.Result != "SUBMIT_RESULT_ACCEPTED" || r.SuggestionID == "" {
			t.Fatalf("first submit item not accepted with a suggestion: %+v", r)
		}
	}
	c.rpc(captureURL, "capture.v1.CaptureService", "SubmitNotifications", owner.token, map[string]any{"notifications": batch(prefix)}, &second)
	for i, r := range second.Results {
		if r.Result != "SUBMIT_RESULT_DUPLICATE" || r.SuggestionID != first.Results[i].SuggestionID {
			t.Fatalf("second submit item not a duplicate of the first: %+v", r)
		}
	}

	var pending listSuggestions
	c.rpc(captureURL, "capture.v1.CaptureService", "ListSuggestions", owner.token, map[string]any{"status": "SUGGESTION_STATUS_PENDING"}, &pending)
	if len(pending.Suggestions) != 2 || pending.PendingCount != 2 {
		t.Fatalf("expected exactly 2 pending suggestions after a duplicate resubmit: %+v", pending)
	}
	var mono *suggestion
	for i := range pending.Suggestions {
		if pending.Suggestions[i].ParserID == "monobank" {
			mono = &pending.Suggestions[i]
		}
	}
	if mono == nil || mono.Amount.AmountMinor != "12550" || mono.Amount.CurrencyCode != "UAH" || mono.Direction != "DIRECTION_DEBIT" {
		t.Fatalf("monobank suggestion not parsed as expected: %+v", pending.Suggestions)
	}

	today := time.Now().Format("2006-01-02")
	var created struct {
		Transaction struct {
			ID string `json:"id"`
		} `json:"transaction"`
	}
	c.rpc(financeURL, "finance.v1.FinanceService", "CreateTransaction", owner.token, map[string]any{
		"type": "TRANSACTION_TYPE_EXPENSE", "accountId": acc.Account.ID, "categoryId": categoryID,
		"amount":     map[string]any{"amountMinor": string(mono.Amount.AmountMinor), "currencyCode": mono.Amount.CurrencyCode},
		"occurredOn": today, "merchant": mono.Merchant, "note": "captured e2e",
		"idempotencyKey": "capture-e2e-" + mono.ID,
	}, &created)
	if created.Transaction.ID == "" {
		t.Fatal("CreateTransaction returned no id")
	}

	var confirmed struct {
		Suggestion suggestion `json:"suggestion"`
	}
	confirm := map[string]any{
		"suggestionId": mono.ID, "financeTransactionId": created.Transaction.ID,
		"accountId": acc.Account.ID, "categoryId": categoryID,
	}
	c.rpc(captureURL, "capture.v1.CaptureService", "ConfirmSuggestion", owner.token, confirm, &confirmed)
	if confirmed.Suggestion.Status != "SUGGESTION_STATUS_CONFIRMED" {
		t.Fatalf("suggestion not confirmed: %+v", confirmed)
	}
	c.rpc(captureURL, "capture.v1.CaptureService", "ConfirmSuggestion", owner.token, confirm, &confirmed)
	if confirmed.Suggestion.Status != "SUGGESTION_STATUS_CONFIRMED" {
		t.Fatalf("confirm is not idempotent: %+v", confirmed)
	}

	var feed struct {
		Days []struct {
			Transactions []struct {
				ID     string `json:"id"`
				Amount struct {
					AmountMinor minor `json:"amountMinor"`
				} `json:"amount"`
			} `json:"transactions"`
		} `json:"days"`
	}
	c.rpc(financeURL, "finance.v1.FinanceService", "ListTransactions", owner.token, map[string]any{
		"scope":    map[string]any{"kind": "SCOPE_KIND_FAMILY"},
		"period":   map[string]any{"granularity": "PERIOD_GRANULARITY_CUSTOM", "range": map[string]any{"from": today, "to": today}},
		"pageSize": 50,
	}, &feed)
	found := false
	for _, d := range feed.Days {
		for _, tx := range d.Transactions {
			if tx.ID == created.Transaction.ID && tx.Amount.AmountMinor == "12550" {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("confirmed transaction %s not in finance ListTransactions: %+v", created.Transaction.ID, feed)
	}

	var remaining listSuggestions
	c.rpc(captureURL, "capture.v1.CaptureService", "ListSuggestions", owner.token, map[string]any{"status": "SUGGESTION_STATUS_PENDING"}, &remaining)
	if remaining.PendingCount != 1 {
		t.Fatalf("expected 1 pending suggestion after confirming one: %+v", remaining)
	}

	other := c.register("other")
	var invite struct {
		Token string `json:"token"`
	}
	c.rpc(familyURL, "family.v1.FamilyService", "InviteMember", owner.token, map[string]any{
		"familyId": fam.Family.ID, "email": other.email, "role": "ROLE_MEMBER",
	}, &invite)
	if invite.Token == "" {
		t.Fatal("InviteMember returned no token")
	}
	c.rpc(familyURL, "family.v1.FamilyService", "AcceptInvitation", other.token, map[string]any{"token": invite.Token}, nil)
	c.login(other)
	c.awaitMembership(other)

	var seen listSuggestions
	c.rpc(captureURL, "capture.v1.CaptureService", "ListSuggestions", other.token, map[string]any{}, &seen)
	if len(seen.Suggestions) != 0 || seen.PendingCount != 0 {
		t.Fatalf("second family member can see the owner's suggestions: %+v", seen)
	}
	if code, _ := c.call(captureURL, "capture.v1.CaptureService", "DismissSuggestion", other.token, map[string]any{"suggestionId": first.Results[0].SuggestionID}); code == http.StatusOK {
		t.Fatal("second family member could dismiss the owner's suggestion")
	}
	var stored struct {
		Notifications []json.RawMessage `json:"notifications"`
	}
	c.rpc(captureURL, "capture.v1.CaptureService", "ListCapturedNotifications", other.token, map[string]any{}, &stored)
	if len(stored.Notifications) != 0 {
		t.Fatalf("second family member can list the owner's captured notifications: %s", stored.Notifications)
	}
}
