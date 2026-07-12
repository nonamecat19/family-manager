package config

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/database"
)

var pinKeys = []string{
	"TELEGRAM_DATABASE_URL",
	"TELEGRAM_DB_MAX_CONNS",
	"TELEGRAM_MIGRATE_MODE",
	"TELEGRAM_HTTP_PORT",
	"TELEGRAM_MODE",
	"TELEGRAM_PUBLIC_URL",
	"TELEGRAM_WEBHOOK_SECRET",
	"TELEGRAM_API_BASE",
	"TELEGRAM_TOKEN_KEY",
	"TELEGRAM_TOKEN_KEY_FILE",
	"TELEGRAM_AUTH_ADDR",
	"TELEGRAM_AUTH_INTERNAL_ADDR",
	"TELEGRAM_FAMILY_ADDR",
	"TELEGRAM_FINANCE_ADDR",
	"TELEGRAM_NOTES_ADDR",
	"TELEGRAM_RECIPES_ADDR",
	"TELEGRAM_TASKS_ADDR",
	"TELEGRAM_TASKS_TICK",
	"TELEGRAM_POLL_TIMEOUT",
	"TELEGRAM_CALL_TIMEOUT",
	"TELEGRAM_LOG_LEVEL",
	"TELEGRAM_LOG_JSON",
	"TELEGRAM_FINANCE_TOKEN",
	"TELEGRAM_FINANCE_TOKEN_FILE",
	"TELEGRAM_RECIPES_TOKEN",
	"TELEGRAM_RECIPES_TOKEN_FILE",
	"TELEGRAM_NOTES_TOKEN",
	"TELEGRAM_NOTES_TOKEN_FILE",
	"TELEGRAM_FAMILY_TOKEN",
	"TELEGRAM_FAMILY_TOKEN_FILE",
	"TELEGRAM_TASKS_TOKEN",
	"TELEGRAM_TASKS_TOKEN_FILE",
}

func pinEnv(t *testing.T, set map[string]string) {
	t.Helper()
	for _, k := range pinKeys {
		t.Setenv(k, "")
	}
	for _, k := range []string{"DATABASE_URL", "TOKEN_KEY", "AUTH_ADDR", "FAMILY_ADDR", "FINANCE_TOKEN"} {
		t.Setenv(k, "")
	}
	for k, v := range set {
		t.Setenv(k, v)
	}
}

func pinMinimal() map[string]string {
	return map[string]string{
		"TELEGRAM_DATABASE_URL":  "postgres://pin@db/pin",
		"TELEGRAM_TOKEN_KEY":     "pin-token-key",
		"TELEGRAM_AUTH_ADDR":     "http://auth:8080",
		"TELEGRAM_FAMILY_ADDR":   "http://family:9090",
		"TELEGRAM_FINANCE_TOKEN": "pin-finance-token",
	}
}

func pinWith(extra map[string]string) map[string]string {
	env := pinMinimal()
	for k, v := range extra {
		env[k] = v
	}
	return env
}

func pinWithout(key string, extra map[string]string) map[string]string {
	env := pinWith(extra)
	delete(env, key)
	return env
}

func TestPinEnvErrorsWithoutAConfig(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"pool size before anything else", map[string]string{"TELEGRAM_DB_MAX_CONNS": "0"},
			`config: TELEGRAM_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"migrate mode", map[string]string{"TELEGRAM_MIGRATE_MODE": "sideways"},
			`config: TELEGRAM_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"token key file missing", pinWith(map[string]string{"TELEGRAM_TOKEN_KEY_FILE": "/nonexistent/pin/key"}),
			"config: read TELEGRAM_TOKEN_KEY_FILE: open /nonexistent/pin/key: no such file or directory"},
		{"bot token file missing", pinWith(map[string]string{"TELEGRAM_NOTES_TOKEN_FILE": "/nonexistent/pin/notes"}),
			"config: read TELEGRAM_NOTES_TOKEN_FILE: open /nonexistent/pin/notes: no such file or directory"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			pinEnv(t, c.env)
			cfg, err := Load()
			if err == nil || err.Error() != c.want {
				t.Fatalf("Load() error = %v, want %q", err, c.want)
			}
			if cfg != nil {
				t.Fatalf("Load() returned a config with the error: %+v", cfg)
			}
		})
	}
}

func TestPinEnvValidationErrorsReturnTheConfigToo(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"empty", map[string]string{}, "config: TELEGRAM_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "TOKEN_KEY": "k",
			"AUTH_ADDR": "http://auth:8080", "FAMILY_ADDR": "http://family:9090", "FINANCE_TOKEN": "t"},
			"config: TELEGRAM_DATABASE_URL is required"},
		{"token key", pinWithout("TELEGRAM_TOKEN_KEY", nil),
			"config: TELEGRAM_TOKEN_KEY or TELEGRAM_TOKEN_KEY_FILE is required (generate: openssl rand -base64 32)"},
		{"auth addr", pinWithout("TELEGRAM_AUTH_ADDR", nil), "config: TELEGRAM_AUTH_ADDR is required"},
		{"auth internal addr not derivable", pinWith(map[string]string{"TELEGRAM_AUTH_ADDR": "auth:8080"}),
			`config: set TELEGRAM_AUTH_INTERNAL_ADDR: cannot derive it from "auth:8080"`},
		{"family addr", pinWithout("TELEGRAM_FAMILY_ADDR", nil),
			"config: TELEGRAM_FAMILY_ADDR is required; every bot reads shared user settings from the family service"},
		{"no bots", pinWithout("TELEGRAM_FINANCE_TOKEN", map[string]string{"TELEGRAM_RECIPES_TOKEN": "   "}),
			"config: no bot tokens set; expected at least one of TELEGRAM_FINANCE_TOKEN, TELEGRAM_RECIPES_TOKEN, TELEGRAM_NOTES_TOKEN, TELEGRAM_FAMILY_TOKEN, TELEGRAM_TASKS_TOKEN"},
		{"tasks tick", pinWith(map[string]string{"TELEGRAM_TASKS_TOKEN": "t", "TELEGRAM_TASKS_TICK": "0s"}),
			"config: TELEGRAM_TASKS_TICK must be a positive duration such as 1m"},
		{"unknown mode", pinWith(map[string]string{"TELEGRAM_MODE": "Push"}),
			`config: TELEGRAM_MODE must be "polling" or "webhook", got "push"`},
		{"webhook without public url", pinWith(map[string]string{"TELEGRAM_MODE": "webhook"}),
			"config: TELEGRAM_PUBLIC_URL is required in webhook mode"},
		{"webhook without secret", pinWith(map[string]string{"TELEGRAM_MODE": "WEBHOOK", "TELEGRAM_PUBLIC_URL": "https://bot.example.com"}),
			"config: TELEGRAM_WEBHOOK_SECRET is required in webhook mode"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			pinEnv(t, c.env)
			cfg, err := Load()
			if err == nil || err.Error() != c.want {
				t.Fatalf("Load() error = %v, want %q", err, c.want)
			}
			if cfg == nil {
				t.Fatal("Load() returned no config with a validation error; today it returns both")
			}
		})
	}
}

func TestPinEnvDefaults(t *testing.T) {
	pinEnv(t, pinMinimal())
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := &Config{
		DatabaseURL:      "postgres://pin@db/pin",
		MigrateMode:      database.MigrationApply,
		HTTPPort:         "8080",
		Mode:             ModePolling,
		TokenKey:         "pin-token-key",
		AuthAddr:         "http://auth:8080",
		AuthInternalAddr: "http://auth:9090",
		FamilyAddr:       "http://family:9090",
		Bots:             []Bot{{Name: "finance", Token: "pin-finance-token"}},
		PollTimeout:      30 * time.Second,
		TasksTick:        time.Minute,
		CallTimeout:      10 * time.Second,
		LogLevel:         "info",
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"TELEGRAM_DATABASE_URL":       "postgres://full@db/full",
		"TELEGRAM_DB_MAX_CONNS":       "4",
		"TELEGRAM_MIGRATE_MODE":       "verify",
		"TELEGRAM_HTTP_PORT":          "18080",
		"TELEGRAM_MODE":               "Webhook",
		"TELEGRAM_PUBLIC_URL":         "https://bot.example.com/",
		"TELEGRAM_WEBHOOK_SECRET":     "pin-secret",
		"TELEGRAM_API_BASE":           "http://fake-telegram:8081/",
		"TELEGRAM_TOKEN_KEY":          "pin-token-key",
		"TELEGRAM_AUTH_ADDR":          "http://auth:8080",
		"TELEGRAM_AUTH_INTERNAL_ADDR": "http://auth-internal:9999/",
		"TELEGRAM_FAMILY_ADDR":        "http://family:9090",
		"TELEGRAM_FINANCE_ADDR":       "http://finance:9090",
		"TELEGRAM_NOTES_ADDR":         "http://notes:9090",
		"TELEGRAM_RECIPES_ADDR":       "http://recipes:9090",
		"TELEGRAM_TASKS_ADDR":         "http://tasks:9090",
		"TELEGRAM_TASKS_TICK":         "2m",
		"TELEGRAM_POLL_TIMEOUT":       "45s",
		"TELEGRAM_CALL_TIMEOUT":       "3s",
		"TELEGRAM_LOG_LEVEL":          "debug",
		"TELEGRAM_LOG_JSON":           "true",
		"TELEGRAM_FINANCE_TOKEN":      " finance-token ",
		"TELEGRAM_RECIPES_TOKEN":      "recipes-token",
		"TELEGRAM_NOTES_TOKEN":        "notes-token",
		"TELEGRAM_FAMILY_TOKEN":       "family-token",
		"TELEGRAM_TASKS_TOKEN":        "tasks-token",
	})
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := &Config{
		DatabaseURL:      "postgres://full@db/full",
		DBMaxConns:       4,
		MigrateMode:      database.MigrationVerify,
		HTTPPort:         "18080",
		Mode:             ModeWebhook,
		PublicURL:        "https://bot.example.com",
		WebhookSecret:    "pin-secret",
		APIBase:          "http://fake-telegram:8081",
		TokenKey:         "pin-token-key",
		AuthAddr:         "http://auth:8080",
		AuthInternalAddr: "http://auth-internal:9999",
		FamilyAddr:       "http://family:9090",
		FinanceAddr:      "http://finance:9090",
		NotesAddr:        "http://notes:9090",
		RecipesAddr:      "http://recipes:9090",
		TasksAddr:        "http://tasks:9090",
		Bots: []Bot{
			{Name: "finance", Token: "finance-token"},
			{Name: "recipes", Token: "recipes-token"},
			{Name: "notes", Token: "notes-token"},
			{Name: "family", Token: "family-token"},
			{Name: "tasks", Token: "tasks-token"},
		},
		PollTimeout: 45 * time.Second,
		TasksTick:   2 * time.Minute,
		CallTimeout: 3 * time.Second,
		LogLevel:    "debug",
		LogJSON:     true,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvFilesWinOverTheVariables(t *testing.T) {
	dir := t.TempDir()
	keyFile := filepath.Join(dir, "token-key")
	notesFile := filepath.Join(dir, "notes-token")
	if err := os.WriteFile(keyFile, []byte("  key-from-file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(notesFile, []byte("\nnotes-from-file\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pinEnv(t, pinWith(map[string]string{
		"TELEGRAM_TOKEN_KEY_FILE":   keyFile,
		"TELEGRAM_NOTES_TOKEN":      "notes-from-env",
		"TELEGRAM_NOTES_TOKEN_FILE": notesFile,
	}))
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.TokenKey != "key-from-file" {
		t.Fatalf("token key = %q, want the file's", cfg.TokenKey)
	}
	want := []Bot{{Name: "finance", Token: "pin-finance-token"}, {Name: "notes", Token: "notes-from-file"}}
	if !reflect.DeepEqual(cfg.Bots, want) {
		t.Fatalf("bots = %+v, want %+v", cfg.Bots, want)
	}
}
