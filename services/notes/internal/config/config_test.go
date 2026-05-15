package config

import (
	"strings"
	"testing"

	"github.com/nnc/family-manager/libs/go/database"
)

var notesKeys = []string{
	"NOTES_DATABASE_URL", "NOTES_DB_URL", "NOTES_DB_USER", "NOTES_DB_PASSWORD", "NOTES_DB_MAX_CONNS",
	"NOTES_MIGRATE_MODE", "NOTES_HTTP_PORT", "NOTES_GRPC_PORT", "NOTES_NATS_URL", "NOTES_JWKS_URL",
	"NOTES_ISSUER", "NOTES_AUDIENCE", "NOTES_STORAGE_PROVIDER", "NOTES_STORAGE_ENDPOINT",
	"NOTES_STORAGE_ACCESS_KEY", "NOTES_STORAGE_SECRET_KEY", "NOTES_STORAGE_USE_SSL", "NOTES_STORAGE_BUCKET",
	"NOTES_ATTACHMENTS_BUCKET", "NOTES_STORAGE_PUBLIC_URL", "NOTES_LOG_LEVEL", "NOTES_LOG_JSON",
	"NOTES_CORS_ALLOWED_ORIGINS",
}

func clean(t *testing.T) {
	t.Helper()
	for _, key := range notesKeys {
		t.Setenv(key, "")
	}
	t.Setenv("NOTES_DB_PASSWORD", "pw")
}

func TestLoadDefaultsMatchTheJavaService(t *testing.T) {
	clean(t)
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DatabaseURL != "postgres://postgres:pw@localhost:5432/notes" {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
	if cfg.DBMaxConns != 10 || cfg.HTTPPort != "8080" || cfg.GRPCPort != "9090" {
		t.Errorf("pool and ports = %d %s %s", cfg.DBMaxConns, cfg.HTTPPort, cfg.GRPCPort)
	}
	if cfg.JWKSURL != "http://auth:8080/.well-known/jwks.json" || cfg.Issuer != "" || cfg.Audience != "" {
		t.Errorf("auth = %q %q %q", cfg.JWKSURL, cfg.Issuer, cfg.Audience)
	}
	if cfg.NATSURL != "" {
		t.Errorf("NATSURL = %q, want events off by default", cfg.NATSURL)
	}
	if cfg.MigrateMode != database.MigrationApply {
		t.Errorf("MigrateMode = %q", cfg.MigrateMode)
	}
	s := cfg.Storage
	if s.Enabled() || s.Provider != ProviderMinIO || s.Bucket != "notes" || s.AttachmentsBucket != "notes-attachments" || s.UseSSL {
		t.Errorf("storage = %+v", s)
	}
	if cfg.LogJSON || cfg.LogLevel != "info" || len(cfg.CORSAllowedOrigins) != 0 {
		t.Errorf("log and cors = %v %q %v", cfg.LogJSON, cfg.LogLevel, cfg.CORSAllowedOrigins)
	}
}

func TestLoadReadsTheJavaEnvironment(t *testing.T) {
	clean(t)
	env := map[string]string{
		"NOTES_DB_URL":               "jdbc:postgresql://postgres:5432/notes?sslmode=disable",
		"NOTES_DB_USER":              "notes",
		"NOTES_DB_PASSWORD":          "p@ss:w/rd",
		"NOTES_DB_MAX_CONNS":         "7",
		"NOTES_JWKS_URL":             "http://auth:8080/.well-known/jwks.json",
		"NOTES_ISSUER":               "family-manager",
		"NOTES_AUDIENCE":             "family-manager",
		"NOTES_NATS_URL":             "nats://nats:4222",
		"NOTES_STORAGE_PROVIDER":     "MinIO",
		"NOTES_STORAGE_ENDPOINT":     "seaweedfs:9000",
		"NOTES_STORAGE_ACCESS_KEY":   "ak",
		"NOTES_STORAGE_SECRET_KEY":   "sk",
		"NOTES_STORAGE_USE_SSL":      "true",
		"NOTES_STORAGE_BUCKET":       "notes-img",
		"NOTES_ATTACHMENTS_BUCKET":   "notes-files",
		"NOTES_STORAGE_PUBLIC_URL":   "http://localhost:9000",
		"NOTES_LOG_JSON":             "true",
		"NOTES_CORS_ALLOWED_ORIGINS": "http://localhost:8081, tauri://localhost",
	}
	for k, v := range env {
		t.Setenv(k, v)
	}
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DatabaseURL != "postgres://notes:p%40ss%3Aw%2Frd@postgres:5432/notes?sslmode=disable" {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
	if cfg.DBMaxConns != 7 || cfg.NATSURL != "nats://nats:4222" || cfg.Issuer != "family-manager" || cfg.Audience != "family-manager" {
		t.Errorf("cfg = %+v", cfg)
	}
	want := Storage{
		Provider: ProviderMinIO, Endpoint: "seaweedfs:9000", AccessKey: "ak", SecretKey: "sk", UseSSL: true,
		Bucket: "notes-img", AttachmentsBucket: "notes-files", PublicURL: "http://localhost:9000",
	}
	if cfg.Storage != want {
		t.Errorf("storage = %+v, want %+v", cfg.Storage, want)
	}
	if !cfg.LogJSON || len(cfg.CORSAllowedOrigins) != 2 {
		t.Errorf("log json %v, cors %v", cfg.LogJSON, cfg.CORSAllowedOrigins)
	}
}

func TestPlainDatabaseURLWins(t *testing.T) {
	clean(t)
	t.Setenv("NOTES_DB_PASSWORD", "")
	t.Setenv("NOTES_DATABASE_URL", "postgres://u:p@db:5432/notes")
	t.Setenv("NOTES_DB_URL", "not-a-jdbc-url")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DatabaseURL != "postgres://u:p@db:5432/notes" {
		t.Errorf("DatabaseURL = %q", cfg.DatabaseURL)
	}
}

func TestLoadRejects(t *testing.T) {
	cases := map[string]map[string]string{
		"no password":        {"NOTES_DB_PASSWORD": ""},
		"not jdbc":           {"NOTES_DB_URL": "postgres://db/notes"},
		"jdbc without db":    {"NOTES_DB_URL": "jdbc:postgresql://db:5432/"},
		"jdbc with user":     {"NOTES_DB_URL": "jdbc:postgresql://x:y@db/notes"},
		"empty user":         {"NOTES_DB_USER": " "},
		"plain not postgres": {"NOTES_DATABASE_URL": "mysql://db/notes"},
		"bad pool":           {"NOTES_DB_MAX_CONNS": "0"},
		"bad migrate mode":   {"NOTES_MIGRATE_MODE": "maybe"},
		"blank jwks":         {"NOTES_JWKS_URL": " "},
		"bad cors":           {"NOTES_CORS_ALLOWED_ORIGINS": "*"},
		"unknown provider":   {"NOTES_STORAGE_ENDPOINT": "s3:9000", "NOTES_STORAGE_PROVIDER": "gcs"},
		"r2 with public url": {"NOTES_STORAGE_ENDPOINT": "x.r2.cloudflarestorage.com", "NOTES_STORAGE_PROVIDER": "r2", "NOTES_STORAGE_PUBLIC_URL": "https://cdn"},
	}
	for name, env := range cases {
		t.Run(name, func(t *testing.T) {
			clean(t)
			for k, v := range env {
				t.Setenv(k, v)
			}
			if _, err := Load(); err == nil {
				t.Fatalf("Load accepted %v", env)
			}
		})
	}
}

func TestStorageChecksWaitForAnEndpoint(t *testing.T) {
	clean(t)
	t.Setenv("NOTES_STORAGE_PROVIDER", "r2")
	t.Setenv("NOTES_STORAGE_PUBLIC_URL", "https://cdn")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Storage.Enabled() {
		t.Fatal("storage enabled without an endpoint")
	}
}

func TestLogValueHoldsNoSecrets(t *testing.T) {
	clean(t)
	t.Setenv("NOTES_DB_PASSWORD", "very-secret")
	t.Setenv("NOTES_STORAGE_ENDPOINT", "s3:9000")
	t.Setenv("NOTES_STORAGE_SECRET_KEY", "storage-secret")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	logged := cfg.LogValue().String()
	if strings.Contains(logged, "very-secret") || strings.Contains(logged, "storage-secret") {
		t.Fatalf("LogValue leaks a secret: %s", logged)
	}
}
