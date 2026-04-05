package config

import (
	"fmt"
	"log/slog"
	"net/url"
	"strings"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	service "github.com/nnc/family-manager/libs/go/service/config"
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

const prefix = "NOTES"

func defaults() map[string]any {
	return map[string]any{
		"DB_URL":             "jdbc:postgresql://localhost:5432/notes",
		"DB_USER":            "postgres",
		"DB_MAX_CONNS":       "10",
		"HTTP_PORT":          "8080",
		"GRPC_PORT":          "9090",
		"LOG_LEVEL":          "info",
		"LOG_JSON":           false,
		"JWKS_URL":           "http://auth:8080/.well-known/jwks.json",
		"STORAGE_PROVIDER":   ProviderMinIO,
		"STORAGE_USE_SSL":    false,
		"STORAGE_BUCKET":     "notes",
		"ATTACHMENTS_BUCKET": "notes-attachments",
	}
}

func Load() (*Config, error) {
	v := viper.New()
	var storage Storage
	c, err := service.LoadCommon(v, prefix, service.Defaults{
		Values:   defaults(),
		Required: []string{"JWKS_URL"},
		Trim:     []string{"NATS_URL", "JWKS_URL", "ISSUER", "AUDIENCE", "DB_MAX_CONNS"},
		DatabaseURL: func(v *viper.Viper) (string, error) {
			return databaseURL(
				strings.TrimSpace(v.GetString("DATABASE_URL")),
				strings.TrimSpace(v.GetString("DB_URL")),
				v.GetString("DB_USER"),
				v.GetString("DB_PASSWORD"),
			)
		},
		Validate: func(v *viper.Viper) error {
			storage = readStorage(v)
			return storage.validate()
		},
	})
	if err != nil {
		return nil, err
	}
	return &Config{
		DatabaseURL:        c.DatabaseURL,
		DBMaxConns:         c.DBMaxConns,
		MigrateMode:        c.MigrateMode,
		HTTPPort:           c.HTTPPort,
		GRPCPort:           c.GRPCPort,
		NATSURL:            c.NATSURL,
		JWKSURL:            c.JWKSURL,
		Issuer:             c.Issuer,
		Audience:           c.Audience,
		Storage:            storage,
		LogLevel:           c.LogLevel,
		LogJSON:            c.LogJSON,
		CORSAllowedOrigins: c.CORSAllowedOrigins,
	}, nil
}

func readStorage(v *viper.Viper) Storage {
	images := service.ReadStorage(v, "STORAGE_BUCKET")
	attachments := service.ReadStorage(v, "ATTACHMENTS_BUCKET")
	return Storage{
		Provider:          strings.ToLower(strings.TrimSpace(images.Provider)),
		Endpoint:          strings.TrimSpace(images.Endpoint),
		AccessKey:         images.AccessKey,
		SecretKey:         images.SecretKey,
		UseSSL:            images.UseSSL,
		Bucket:            strings.TrimSpace(images.Bucket),
		AttachmentsBucket: strings.TrimSpace(attachments.Bucket),
		PublicURL:         strings.TrimSpace(images.PublicURL),
	}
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
