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
	"CAPTURE_DATABASE_URL",
	"CAPTURE_DB_MAX_CONNS",
	"CAPTURE_MIGRATE_MODE",
	"CAPTURE_HTTP_PORT",
	"CAPTURE_GRPC_PORT",
	"CAPTURE_NATS_URL",
	"CAPTURE_JWKS_URL",
	"CAPTURE_ISSUER",
	"CAPTURE_AUDIENCE",
	"CAPTURE_LOG_LEVEL",
	"CAPTURE_LOG_JSON",
	"CAPTURE_CORS_ALLOWED_ORIGINS",
	"CAPTURE_SEAL_KEY",
	"CAPTURE_SEAL_KEY_FILE",
	"CAPTURE_RETENTION",
	"CAPTURE_PURGE_INTERVAL",
}

func pinEnv(t *testing.T, set map[string]string) {
	t.Helper()
	for _, k := range pinKeys {
		t.Setenv(k, "")
	}
	for _, k := range []string{"DATABASE_URL", "JWKS_URL", "HTTP_PORT"} {
		t.Setenv(k, "")
	}
	for k, v := range set {
		t.Setenv(k, v)
	}
}

func pinMinimal() map[string]string {
	return map[string]string{
		"CAPTURE_DATABASE_URL": "postgres://pin@db/pin",
		"CAPTURE_JWKS_URL":     "http://auth:8080/.well-known/jwks.json",
		"CAPTURE_SEAL_KEY":     "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
	}
}

func pinWith(extra map[string]string) map[string]string {
	env := pinMinimal()
	for k, v := range extra {
		env[k] = v
	}
	return env
}

func TestPinEnvErrors(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"empty", map[string]string{}, "config: CAPTURE_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
			"config: CAPTURE_DATABASE_URL is required"},
		{"pool size before the database url", map[string]string{"CAPTURE_DB_MAX_CONNS": "0"},
			`config: CAPTURE_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"non-numeric pool size", pinWith(map[string]string{"CAPTURE_DB_MAX_CONNS": "many"}),
			`config: CAPTURE_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
		{"migrate mode before the database url", map[string]string{"CAPTURE_MIGRATE_MODE": "sideways"},
			`config: CAPTURE_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"cors wildcard", pinWith(map[string]string{"CAPTURE_CORS_ALLOWED_ORIGINS": "*"}),
			`config: CAPTURE_CORS_ALLOWED_ORIGINS: "*" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"cors default port", pinWith(map[string]string{"CAPTURE_CORS_ALLOWED_ORIGINS": "https://app.example.com:443"}),
			`config: CAPTURE_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"jwks url", map[string]string{"CAPTURE_DATABASE_URL": "postgres://x", "CAPTURE_SEAL_KEY": "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="}, "config: CAPTURE_JWKS_URL is required"},
		{"seal key missing", map[string]string{"CAPTURE_DATABASE_URL": "postgres://x", "CAPTURE_JWKS_URL": "http://auth/jwks"}, "config: CAPTURE_SEAL_KEY is required (openssl rand -base64 32)"},
		{"seal key short", pinWith(map[string]string{"CAPTURE_SEAL_KEY": "c2hvcnQ="}), "config: CAPTURE_SEAL_KEY must be 32 bytes, base64 (openssl rand -base64 32)"},
		{"seal key not base64", pinWith(map[string]string{"CAPTURE_SEAL_KEY": "not base64!"}), "config: CAPTURE_SEAL_KEY must be 32 bytes, base64 (openssl rand -base64 32)"},
		{"seal key file missing", pinWith(map[string]string{"CAPTURE_SEAL_KEY_FILE": "/nonexistent/pin/seal.key"}), "config: read CAPTURE_SEAL_KEY_FILE: open /nonexistent/pin/seal.key: no such file or directory"},
		{"zero retention", pinWith(map[string]string{"CAPTURE_RETENTION": "0s"}), "config: CAPTURE_RETENTION and CAPTURE_PURGE_INTERVAL must be positive"},
		{"negative purge interval", pinWith(map[string]string{"CAPTURE_PURGE_INTERVAL": "-1h"}), "config: CAPTURE_RETENTION and CAPTURE_PURGE_INTERVAL must be positive"},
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

func TestPinEnvDefaults(t *testing.T) {
	pinEnv(t, pinMinimal())
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := &Config{
		DatabaseURL:   "postgres://pin@db/pin",
		MigrateMode:   database.MigrationApply,
		HTTPPort:      "8080",
		GRPCPort:      "9090",
		NATSURL:       "nats://localhost:4222",
		JWKSURL:       "http://auth:8080/.well-known/jwks.json",
		Issuer:        "family-manager",
		Audience:      "family-manager",
		LogLevel:      "info",
		SealKey:       []byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31},
		Retention:     2160 * time.Hour,
		PurgeInterval: time.Hour,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"CAPTURE_DATABASE_URL":         "postgres://full@db/full",
		"CAPTURE_DB_MAX_CONNS":         "7",
		"CAPTURE_MIGRATE_MODE":         "verify",
		"CAPTURE_HTTP_PORT":            "18080",
		"CAPTURE_GRPC_PORT":            "19090",
		"CAPTURE_NATS_URL":             "nats://nats:4222",
		"CAPTURE_JWKS_URL":             "http://auth/jwks",
		"CAPTURE_ISSUER":               "issuer-x",
		"CAPTURE_AUDIENCE":             "audience-x",
		"CAPTURE_LOG_LEVEL":            "debug",
		"CAPTURE_LOG_JSON":             "true",
		"CAPTURE_CORS_ALLOWED_ORIGINS": "https://app.example.com, tauri://localhost,",
		"CAPTURE_SEAL_KEY":             "  AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=  ",
		"CAPTURE_RETENTION":            "48h",
		"CAPTURE_PURGE_INTERVAL":       "10m",
	})
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := &Config{
		DatabaseURL:        "postgres://full@db/full",
		DBMaxConns:         7,
		MigrateMode:        database.MigrationVerify,
		HTTPPort:           "18080",
		GRPCPort:           "19090",
		NATSURL:            "nats://nats:4222",
		JWKSURL:            "http://auth/jwks",
		Issuer:             "issuer-x",
		Audience:           "audience-x",
		LogLevel:           "debug",
		LogJSON:            true,
		CORSAllowedOrigins: []string{"https://app.example.com", "tauri://localhost"},
		SealKey:            []byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31},
		Retention:          48 * time.Hour,
		PurgeInterval:      10 * time.Minute,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvSealKeyFileWinsOverTheVariable(t *testing.T) {
	path := filepath.Join(t.TempDir(), "seal.key")
	if err := os.WriteFile(path, []byte("\nAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pinEnv(t, pinWith(map[string]string{"CAPTURE_SEAL_KEY": "c2hvcnQ=", "CAPTURE_SEAL_KEY_FILE": path}))
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(cfg.SealKey, []byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31}) {
		t.Fatalf("seal key = %v, want the file's key", cfg.SealKey)
	}
}
