package config

import (
	"encoding/base64"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	svcconfig "github.com/nnc/family-manager/libs/go/service/config"
)

const prefix = "TASKS"

type Config struct {
	DatabaseURL string
	DBMaxConns  int32
	MigrateMode database.MigrationMode
	HTTPPort    string
	GRPCPort    string
	NATSURL     string

	JWKSURL  string
	Issuer   string
	Audience string

	FamilyAddr       string
	FamilyPublicAddr string

	DefaultTimezone string

	GoogleClientID     string
	GoogleClientSecret string
	GoogleRedirectURL  string
	TokenKey           string

	ReminderTick time.Duration
	SyncTick     time.Duration

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func (c *Config) GoogleConfigured() bool {
	return c.GoogleClientID != "" && c.GoogleClientSecret != "" && c.GoogleRedirectURL != "" && c.TokenKey != ""
}

func (c *Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("http_port", c.HTTPPort),
		slog.String("grpc_port", c.GRPCPort),
		slog.String("family_addr", c.FamilyAddr),
		slog.String("default_timezone", c.DefaultTimezone),
		slog.Bool("google_configured", c.GoogleConfigured()),
		slog.Duration("reminder_tick", c.ReminderTick),
		slog.Duration("sync_tick", c.SyncTick),
	)
}

func (c *Config) validateGoogle() error {
	set := 0
	for _, v := range []string{c.GoogleClientID, c.GoogleClientSecret, c.GoogleRedirectURL, c.TokenKey} {
		if v != "" {
			set++
		}
	}
	if set == 0 {
		return nil
	}
	if set != 4 {
		return fmt.Errorf("config: set all of TASKS_GOOGLE_CLIENT_ID, TASKS_GOOGLE_CLIENT_SECRET, " +
			"TASKS_GOOGLE_REDIRECT_URL and TASKS_TOKEN_KEY, or none of them")
	}
	key, err := base64.StdEncoding.DecodeString(c.TokenKey)
	if err != nil || len(key) != 32 {
		return fmt.Errorf("config: TASKS_TOKEN_KEY must be 32 bytes, base64 (openssl rand -base64 32)")
	}
	return nil
}

func (c *Config) loadOwn(v *viper.Viper) error {
	c.FamilyAddr = strings.TrimSuffix(v.GetString("FAMILY_ADDR"), "/")
	c.FamilyPublicAddr = strings.TrimSuffix(v.GetString("FAMILY_PUBLIC_ADDR"), "/")
	c.DefaultTimezone = v.GetString("DEFAULT_TIMEZONE")
	c.GoogleClientID = strings.TrimSpace(v.GetString("GOOGLE_CLIENT_ID"))
	c.GoogleClientSecret = strings.TrimSpace(v.GetString("GOOGLE_CLIENT_SECRET"))
	c.GoogleRedirectURL = strings.TrimSpace(v.GetString("GOOGLE_REDIRECT_URL"))
	c.TokenKey = strings.TrimSpace(v.GetString("TOKEN_KEY"))
	c.ReminderTick = v.GetDuration("REMINDER_TICK")
	c.SyncTick = v.GetDuration("SYNC_TICK")

	if c.FamilyAddr == "" {
		return fmt.Errorf("config: TASKS_FAMILY_ADDR (family's internal listener, :9090) is required")
	}
	if c.FamilyPublicAddr == "" {
		return fmt.Errorf("config: TASKS_FAMILY_PUBLIC_ADDR (family's public listener, :8080) is required")
	}
	if _, err := time.LoadLocation(c.DefaultTimezone); err != nil {
		return fmt.Errorf("config: TASKS_DEFAULT_TIMEZONE %q: %w", c.DefaultTimezone, err)
	}
	if c.ReminderTick <= 0 || c.SyncTick <= 0 {
		return fmt.Errorf("config: TASKS_REMINDER_TICK and TASKS_SYNC_TICK must be positive")
	}
	return c.validateGoogle()
}

func Load() (*Config, error) {
	cfg := &Config{}
	common, err := svcconfig.LoadCommon(viper.New(), prefix, svcconfig.Defaults{
		Values: svcconfig.Merge(svcconfig.Standard(), map[string]any{
			"DEFAULT_TIMEZONE": "Europe/Kyiv",
			"REMINDER_TICK":    "1m",
			"SYNC_TICK":        "5m",
		}),
		Required: svcconfig.StandardRequired(),
		Validate: cfg.loadOwn,
	})
	if err != nil {
		return nil, err
	}
	cfg.DatabaseURL = common.DatabaseURL
	cfg.DBMaxConns = common.DBMaxConns
	cfg.MigrateMode = common.MigrateMode
	cfg.HTTPPort = common.HTTPPort
	cfg.GRPCPort = common.GRPCPort
	cfg.NATSURL = common.NATSURL
	cfg.JWKSURL = common.JWKSURL
	cfg.Issuer = common.Issuer
	cfg.Audience = common.Audience
	cfg.LogLevel = common.LogLevel
	cfg.LogJSON = common.LogJSON
	cfg.CORSAllowedOrigins = common.CORSAllowedOrigins
	return cfg, nil
}
