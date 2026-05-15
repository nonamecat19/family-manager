package config

import (
	"fmt"
	"log/slog"
	"net/url"
	"strings"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/rpc"
)

const (
	ProviderMinIO = "minio"
	ProviderR2    = "r2"
)

type Storage struct {
	Provider          string
	Endpoint          string
	AccessKey         string
	SecretKey         string
	UseSSL            bool
	Bucket            string
	AttachmentsBucket string
	PublicURL         string
}

func (s Storage) Enabled() bool {
	return s.Endpoint != ""
}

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

	Storage Storage

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func (c *Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("http_port", c.HTTPPort),
		slog.String("grpc_port", c.GRPCPort),
		slog.Bool("events", c.NATSURL != ""),
		slog.Bool("storage", c.Storage.Enabled()),
		slog.String("storage_provider", c.Storage.Provider),
		slog.String("attachments_bucket", c.Storage.AttachmentsBucket),
	)
}

func Load() (*Config, error) {
	v := viper.New()
	v.SetEnvPrefix("NOTES")
	v.AutomaticEnv()

	v.SetDefault("DB_URL", "jdbc:postgresql://localhost:5432/notes")
	v.SetDefault("DB_USER", "postgres")
	v.SetDefault("DB_MAX_CONNS", "10")
	v.SetDefault("HTTP_PORT", "8080")
	v.SetDefault("GRPC_PORT", "9090")
	v.SetDefault("LOG_LEVEL", "info")
	v.SetDefault("LOG_JSON", false)
	v.SetDefault("JWKS_URL", "http://auth:8080/.well-known/jwks.json")
	v.SetDefault("STORAGE_PROVIDER", ProviderMinIO)
	v.SetDefault("STORAGE_USE_SSL", false)
	v.SetDefault("STORAGE_BUCKET", "notes")
	v.SetDefault("ATTACHMENTS_BUCKET", "notes-attachments")

	cfg := &Config{
		HTTPPort: v.GetString("HTTP_PORT"),
		GRPCPort: v.GetString("GRPC_PORT"),
		NATSURL:  strings.TrimSpace(v.GetString("NATS_URL")),
		JWKSURL:  strings.TrimSpace(v.GetString("JWKS_URL")),
		Issuer:   strings.TrimSpace(v.GetString("ISSUER")),
		Audience: strings.TrimSpace(v.GetString("AUDIENCE")),
		Storage: Storage{
			Provider:          strings.ToLower(strings.TrimSpace(v.GetString("STORAGE_PROVIDER"))),
			Endpoint:          strings.TrimSpace(v.GetString("STORAGE_ENDPOINT")),
			AccessKey:         v.GetString("STORAGE_ACCESS_KEY"),
			SecretKey:         v.GetString("STORAGE_SECRET_KEY"),
			UseSSL:            v.GetBool("STORAGE_USE_SSL"),
			Bucket:            strings.TrimSpace(v.GetString("STORAGE_BUCKET")),
			AttachmentsBucket: strings.TrimSpace(v.GetString("ATTACHMENTS_BUCKET")),
			PublicURL:         strings.TrimSpace(v.GetString("STORAGE_PUBLIC_URL")),
		},
		LogLevel: v.GetString("LOG_LEVEL"),
		LogJSON:  v.GetBool("LOG_JSON"),
	}

	dsn, err := databaseURL(
		strings.TrimSpace(v.GetString("DATABASE_URL")),
		strings.TrimSpace(v.GetString("DB_URL")),
		v.GetString("DB_USER"),
		v.GetString("DB_PASSWORD"),
	)
	if err != nil {
		return nil, err
	}
	cfg.DatabaseURL = dsn

	maxConns, err := database.ParseMaxConns(strings.TrimSpace(v.GetString("DB_MAX_CONNS")))
	if err != nil {
		return nil, fmt.Errorf("config: NOTES_DB_MAX_CONNS: %w", err)
	}
	cfg.DBMaxConns = maxConns
	migrateMode, err := database.ParseMigrationMode(v.GetString("MIGRATE_MODE"))
	if err != nil {
		return nil, fmt.Errorf("config: NOTES_MIGRATE_MODE: %w", err)
	}
	cfg.MigrateMode = migrateMode

	if cfg.JWKSURL == "" {
		return nil, fmt.Errorf("config: NOTES_JWKS_URL is required")
	}
	if err := cfg.Storage.validate(); err != nil {
		return nil, err
	}
	corsOrigins, err := rpc.ParseAllowedOrigins(v.GetString("CORS_ALLOWED_ORIGINS"))
	if err != nil {
		return nil, fmt.Errorf("config: NOTES_CORS_ALLOWED_ORIGINS: %w", err)
	}
	cfg.CORSAllowedOrigins = corsOrigins
	return cfg, nil
}

func (s *Storage) validate() error {
	if s.Provider == "" {
		s.Provider = ProviderMinIO
	}
	if s.Bucket == "" {
		s.Bucket = "notes"
	}
	if s.AttachmentsBucket == "" {
		s.AttachmentsBucket = "notes-attachments"
	}
	if !s.Enabled() {
		return nil
	}
	if s.Provider != ProviderMinIO && s.Provider != ProviderR2 {
		return fmt.Errorf("config: NOTES_STORAGE_PROVIDER %q: want %s or %s", s.Provider, ProviderMinIO, ProviderR2)
	}
	if s.Provider == ProviderR2 && s.PublicURL != "" {
		return fmt.Errorf("config: NOTES_STORAGE_PUBLIC_URL must be unset with the r2 provider: " +
			"attachments need a private bucket")
	}
	return nil
}

func databaseURL(plain, jdbc, user, password string) (string, error) {
	if plain != "" {
		u, err := url.Parse(plain)
		if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "" {
			return "", fmt.Errorf("config: NOTES_DATABASE_URL is not a postgres:// URL")
		}
		return plain, nil
	}
	const prefix = "jdbc:postgresql://"
	if !strings.HasPrefix(jdbc, prefix) {
		return "", fmt.Errorf("config: NOTES_DB_URL must start with %s, or set NOTES_DATABASE_URL", prefix)
	}
	if password == "" {
		return "", fmt.Errorf("config: NOTES_DB_PASSWORD is required with NOTES_DB_URL")
	}
	u, err := url.Parse("postgres://" + strings.TrimPrefix(jdbc, prefix))
	if err != nil || u.Host == "" || u.User != nil {
		return "", fmt.Errorf("config: NOTES_DB_URL is not jdbc:postgresql://host[:port]/database[?params]")
	}
	if strings.Trim(u.Path, "/") == "" {
		return "", fmt.Errorf("config: NOTES_DB_URL names no database")
	}
	if strings.TrimSpace(user) == "" {
		return "", fmt.Errorf("config: NOTES_DB_USER must not be empty")
	}
	u.User = url.UserPassword(user, password)
	return u.String(), nil
}
