package config

import (
	"fmt"
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/rpc"
)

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

	BaseCurrency string
	Timezone     string

	InstallmentTick  time.Duration
	SubscriptionTick time.Duration

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func Load() (*Config, error) {
	v := viper.New()
	v.SetEnvPrefix("FINANCE")
	v.AutomaticEnv()

	v.SetDefault("HTTP_PORT", "8080")
	v.SetDefault("GRPC_PORT", "9090")
	v.SetDefault("NATS_URL", "nats://localhost:4222")
	v.SetDefault("LOG_LEVEL", "info")
	v.SetDefault("LOG_JSON", false)
	v.SetDefault("ISSUER", "family-manager")
	v.SetDefault("AUDIENCE", "family-manager")
	v.SetDefault("BASE_CURRENCY", "UAH")
	v.SetDefault("TIMEZONE", "Europe/Kyiv")
	v.SetDefault("INSTALLMENT_TICK", "1h")
	v.SetDefault("SUBSCRIPTION_TICK", "1h")

	cfg := &Config{
		DatabaseURL:      v.GetString("DATABASE_URL"),
		HTTPPort:         v.GetString("HTTP_PORT"),
		GRPCPort:         v.GetString("GRPC_PORT"),
		NATSURL:          v.GetString("NATS_URL"),
		JWKSURL:          v.GetString("JWKS_URL"),
		Issuer:           v.GetString("ISSUER"),
		Audience:         v.GetString("AUDIENCE"),
		BaseCurrency:     v.GetString("BASE_CURRENCY"),
		Timezone:         v.GetString("TIMEZONE"),
		InstallmentTick:  v.GetDuration("INSTALLMENT_TICK"),
		SubscriptionTick: v.GetDuration("SUBSCRIPTION_TICK"),
		LogLevel:         v.GetString("LOG_LEVEL"),
		LogJSON:          v.GetBool("LOG_JSON"),
	}

	maxConns, err := database.ParseMaxConns(v.GetString("DB_MAX_CONNS"))
	if err != nil {
		return nil, fmt.Errorf("config: FINANCE_DB_MAX_CONNS: %w", err)
	}
	cfg.DBMaxConns = maxConns
	migrateMode, err := database.ParseMigrationMode(v.GetString("MIGRATE_MODE"))
	if err != nil {
		return nil, fmt.Errorf("config: FINANCE_MIGRATE_MODE: %w", err)
	}
	cfg.MigrateMode = migrateMode

	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("config: FINANCE_DATABASE_URL is required")
	}
	if cfg.JWKSURL == "" {
		return nil, fmt.Errorf("config: FINANCE_JWKS_URL is required")
	}
	corsOrigins, err := rpc.ParseAllowedOrigins(v.GetString("CORS_ALLOWED_ORIGINS"))
	if err != nil {
		return nil, fmt.Errorf("config: FINANCE_CORS_ALLOWED_ORIGINS: %w", err)
	}
	cfg.CORSAllowedOrigins = corsOrigins
	return cfg, nil
}
