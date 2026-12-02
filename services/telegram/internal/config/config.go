package config

import (
	"fmt"
	"net"
	"net/url"
	"strings"
	"time"

	"github.com/nnc/family-manager/libs/go/database"
	svcconfig "github.com/nnc/family-manager/libs/go/service/config"
)

type Mode string

const (
	ModePolling Mode = "polling"
	ModeWebhook Mode = "webhook"
)

type Bot struct {
	Name  string
	Token string
}

type Config struct {
	DatabaseURL string
	DBMaxConns  int32
	MigrateMode database.MigrationMode
	HTTPPort    string

	Mode          Mode
	PublicURL     string
	WebhookSecret string

	APIBase string

	TokenKey string

	AuthAddr         string
	AuthInternalAddr string

	FamilyAddr  string
	FinanceAddr string
	NotesAddr   string
	RecipesAddr string
	TasksAddr   string

	Bots []Bot

	PollTimeout time.Duration
	TasksTick   time.Duration
	CallTimeout time.Duration

	LogLevel string
	LogJSON  bool
}

var botNames = []string{"finance", "recipes", "notes", "family", "tasks"}

const prefix = "TELEGRAM"

func Load() (*Config, error) {
	v := svcconfig.New(prefix, map[string]any{
		"HTTP_PORT":    "8080",
		"MODE":         string(ModePolling),
		"POLL_TIMEOUT": 30 * time.Second,
		"CALL_TIMEOUT": 10 * time.Second,
		"TASKS_TICK":   time.Minute,
		"LOG_LEVEL":    "info",
		"LOG_JSON":     false,
	})

	cfg := &Config{
		DatabaseURL:   v.GetString("DATABASE_URL"),
		HTTPPort:      v.GetString("HTTP_PORT"),
		Mode:          Mode(strings.ToLower(v.GetString("MODE"))),
		PublicURL:     strings.TrimSuffix(v.GetString("PUBLIC_URL"), "/"),
		WebhookSecret: v.GetString("WEBHOOK_SECRET"),
		APIBase:       strings.TrimSuffix(v.GetString("API_BASE"), "/"),
		TokenKey:      v.GetString("TOKEN_KEY"),
		AuthAddr:      v.GetString("AUTH_ADDR"),

		AuthInternalAddr: strings.TrimSuffix(v.GetString("AUTH_INTERNAL_ADDR"), "/"),

		FamilyAddr:  v.GetString("FAMILY_ADDR"),
		FinanceAddr: v.GetString("FINANCE_ADDR"),
		NotesAddr:   v.GetString("NOTES_ADDR"),
		RecipesAddr: v.GetString("RECIPES_ADDR"),
		TasksAddr:   v.GetString("TASKS_ADDR"),
		TasksTick:   v.GetDuration("TASKS_TICK"),
		PollTimeout: v.GetDuration("POLL_TIMEOUT"),
		CallTimeout: v.GetDuration("CALL_TIMEOUT"),
		LogLevel:    v.GetString("LOG_LEVEL"),
		LogJSON:     v.GetBool("LOG_JSON"),
	}

	key, ok, err := svcconfig.SecretFile(v, prefix, "TOKEN_KEY")
	if err != nil {
		return nil, err
	}
	if ok {
		cfg.TokenKey = key
	}

	for _, name := range botNames {
		tokenKey := strings.ToUpper(name) + "_TOKEN"
		token := strings.TrimSpace(v.GetString(tokenKey))
		fromFile, ok, err := svcconfig.SecretFile(v, prefix, tokenKey)
		if err != nil {
			return nil, err
		}
		if ok {
			token = fromFile
		}
		if token == "" {
			continue
		}
		cfg.Bots = append(cfg.Bots, Bot{Name: name, Token: token})
	}

	maxConns, err := svcconfig.MaxConns(v, prefix)
	if err != nil {
		return nil, err
	}
	cfg.DBMaxConns = maxConns
	migrateMode, err := svcconfig.MigrateMode(v, prefix)
	if err != nil {
		return nil, err
	}
	cfg.MigrateMode = migrateMode

	return cfg, cfg.validate()
}

func (c *Config) validate() error {
	if c.DatabaseURL == "" {
		return fmt.Errorf("config: TELEGRAM_DATABASE_URL is required")
	}
	if c.TokenKey == "" {
		return fmt.Errorf("config: TELEGRAM_TOKEN_KEY or TELEGRAM_TOKEN_KEY_FILE is required " +
			"(generate: openssl rand -base64 32)")
	}
	if c.AuthAddr == "" {
		return fmt.Errorf("config: TELEGRAM_AUTH_ADDR is required")
	}
	if c.AuthInternalAddr == "" {
		addr, err := internalAddr(c.AuthAddr)
		if err != nil {
			return fmt.Errorf("config: set TELEGRAM_AUTH_INTERNAL_ADDR: %w", err)
		}
		c.AuthInternalAddr = addr
	}
	if c.FamilyAddr == "" {
		return fmt.Errorf("config: TELEGRAM_FAMILY_ADDR is required; " +
			"every bot reads shared user settings from the family service")
	}
	if len(c.Bots) == 0 {
		return fmt.Errorf("config: no bot tokens set; expected at least one of %s",
			strings.Join(tokenVars(), ", "))
	}
	for _, b := range c.Bots {
		if b.Name == "tasks" && c.TasksTick <= 0 {
			return fmt.Errorf("config: TELEGRAM_TASKS_TICK must be a positive duration such as 1m")
		}
	}
	switch c.Mode {
	case ModePolling:
	case ModeWebhook:
		if c.PublicURL == "" {
			return fmt.Errorf("config: TELEGRAM_PUBLIC_URL is required in webhook mode")
		}
		if c.WebhookSecret == "" {
			return fmt.Errorf("config: TELEGRAM_WEBHOOK_SECRET is required in webhook mode")
		}
	default:
		return fmt.Errorf("config: TELEGRAM_MODE must be %q or %q, got %q",
			ModePolling, ModeWebhook, c.Mode)
	}
	return nil
}

const authInternalPort = "9090"

func internalAddr(public string) (string, error) {
	u, err := url.Parse(public)
	if err != nil || u.Scheme == "" || u.Hostname() == "" {
		return "", fmt.Errorf("cannot derive it from %q", public)
	}
	return (&url.URL{Scheme: u.Scheme, Host: net.JoinHostPort(u.Hostname(), authInternalPort)}).String(), nil
}

func tokenVars() []string {
	vars := make([]string, 0, len(botNames))
	for _, name := range botNames {
		vars = append(vars, "TELEGRAM_"+strings.ToUpper(name)+"_TOKEN")
	}
	return vars
}

func (c *Config) AddrFor(bot string) string {
	switch bot {
	case "finance":
		return c.FinanceAddr
	case "recipes":
		return c.RecipesAddr
	case "notes":
		return c.NotesAddr
	case "family":
		return c.FamilyAddr
	case "tasks":
		return c.TasksAddr
	default:
		return ""
	}
}
