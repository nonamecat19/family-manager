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

	LogLevel string
	LogJSON  bool

	InvitationTTL time.Duration

	CORSAllowedOrigins []string
}

func Load() (*Config, error) {
	v := viper.New()
	v.SetEnvPrefix("FAMILY")
	v.AutomaticEnv()

	v.SetDefault("HTTP_PORT", "8080")
	v.SetDefault("GRPC_PORT", "9090")
	v.SetDefault("NATS_URL", "nats://localhost:4222")
	v.SetDefault("LOG_LEVEL", "info")
	v.SetDefault("LOG_JSON", false)
	v.SetDefault("ISSUER", "family-manager")
	v.SetDefault("AUDIENCE", "family-manager")
	v.SetDefault("INVITATION_TTL", 7*24*time.Hour)

	cfg := &Config{
		DatabaseURL:   v.GetString("DATABASE_URL"),
		HTTPPort:      v.GetString("HTTP_PORT"),
		GRPCPort:      v.GetString("GRPC_PORT"),
		NATSURL:       v.GetString("NATS_URL"),
		JWKSURL:       v.GetString("JWKS_URL"),
		Issuer:        v.GetString("ISSUER"),
		Audience:      v.GetString("AUDIENCE"),
		LogLevel:      v.GetString("LOG_LEVEL"),
		LogJSON:       v.GetBool("LOG_JSON"),
		InvitationTTL: v.GetDuration("INVITATION_TTL"),
	}

	maxConns, err := database.ParseMaxConns(v.GetString("DB_MAX_CONNS"))
	if err != nil {
		return nil, fmt.Errorf("config: FAMILY_DB_MAX_CONNS: %w", err)
	}
	cfg.DBMaxConns = maxConns
	migrateMode, err := database.ParseMigrationMode(v.GetString("MIGRATE_MODE"))
	if err != nil {
		return nil, fmt.Errorf("config: FAMILY_MIGRATE_MODE: %w", err)
	}
	cfg.MigrateMode = migrateMode

	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("config: FAMILY_DATABASE_URL is required")
	}
	if cfg.JWKSURL == "" {
		return nil, fmt.Errorf("config: FAMILY_JWKS_URL is required")
	}
	corsOrigins, err := rpc.ParseAllowedOrigins(v.GetString("CORS_ALLOWED_ORIGINS"))
	if err != nil {
		return nil, fmt.Errorf("config: FAMILY_CORS_ALLOWED_ORIGINS: %w", err)
	}
	cfg.CORSAllowedOrigins = corsOrigins
	return cfg, nil
}
