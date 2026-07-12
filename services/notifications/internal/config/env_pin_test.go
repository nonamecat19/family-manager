package config

import (
	"reflect"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/database"
)

var pinKeys = []string{
	"NOTIFICATIONS_DATABASE_URL",
	"NOTIFICATIONS_DB_MAX_CONNS",
	"NOTIFICATIONS_MIGRATE_MODE",
	"NOTIFICATIONS_HTTP_PORT",
	"NOTIFICATIONS_NATS_URL",
	"NOTIFICATIONS_JWKS_URL",
	"NOTIFICATIONS_ISSUER",
	"NOTIFICATIONS_AUDIENCE",
	"NOTIFICATIONS_LOG_LEVEL",
	"NOTIFICATIONS_LOG_JSON",
	"NOTIFICATIONS_CORS_ALLOWED_ORIGINS",
	"NOTIFICATIONS_FAMILY_ADDR",
	"NOTIFICATIONS_EXPO_URL",
	"NOTIFICATIONS_EXPO_ACCESS_TOKEN",
	"NOTIFICATIONS_RECEIPT_INTERVAL",
	"NOTIFICATIONS_RECEIPT_DELAY",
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
		"NOTIFICATIONS_DATABASE_URL": "postgres://pin@db/pin",
		"NOTIFICATIONS_JWKS_URL":     "http://auth:8080/.well-known/jwks.json",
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
		{"empty", map[string]string{}, "config: NOTIFICATIONS_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
			"config: NOTIFICATIONS_DATABASE_URL is required"},
		{"pool size before the database url", map[string]string{"NOTIFICATIONS_DB_MAX_CONNS": "0"},
			`config: NOTIFICATIONS_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"non-numeric pool size", pinWith(map[string]string{"NOTIFICATIONS_DB_MAX_CONNS": "many"}),
			`config: NOTIFICATIONS_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
		{"migrate mode before the database url", map[string]string{"NOTIFICATIONS_MIGRATE_MODE": "sideways"},
			`config: NOTIFICATIONS_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"cors wildcard", pinWith(map[string]string{"NOTIFICATIONS_CORS_ALLOWED_ORIGINS": "*"}),
			`config: NOTIFICATIONS_CORS_ALLOWED_ORIGINS: "*" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"cors default port", pinWith(map[string]string{"NOTIFICATIONS_CORS_ALLOWED_ORIGINS": "https://app.example.com:443"}),
			`config: NOTIFICATIONS_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"jwks url", map[string]string{"NOTIFICATIONS_DATABASE_URL": "postgres://x"}, "config: NOTIFICATIONS_JWKS_URL is required"},
		{"zero receipt interval", pinWith(map[string]string{"NOTIFICATIONS_RECEIPT_INTERVAL": "0s"}), "config: NOTIFICATIONS_RECEIPT_INTERVAL must be positive"},
		{"negative receipt interval", pinWith(map[string]string{"NOTIFICATIONS_RECEIPT_INTERVAL": "-1m"}), "config: NOTIFICATIONS_RECEIPT_INTERVAL must be positive"},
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
		DatabaseURL:     "postgres://pin@db/pin",
		MigrateMode:     database.MigrationApply,
		HTTPPort:        "8080",
		NATSURL:         "nats://localhost:4222",
		JWKSURL:         "http://auth:8080/.well-known/jwks.json",
		Issuer:          "family-manager",
		Audience:        "family-manager",
		LogLevel:        "info",
		FamilyAddr:      "http://localhost:9092",
		ExpoURL:         "https://exp.host/--/api/v2/push",
		ReceiptInterval: 5 * time.Minute,
		ReceiptDelay:    15 * time.Minute,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"NOTIFICATIONS_DATABASE_URL":         "postgres://full@db/full",
		"NOTIFICATIONS_DB_MAX_CONNS":         "7",
		"NOTIFICATIONS_MIGRATE_MODE":         "verify",
		"NOTIFICATIONS_HTTP_PORT":            "18080",
		"NOTIFICATIONS_NATS_URL":             "nats://nats:4222",
		"NOTIFICATIONS_JWKS_URL":             "http://auth/jwks",
		"NOTIFICATIONS_ISSUER":               "issuer-x",
		"NOTIFICATIONS_AUDIENCE":             "audience-x",
		"NOTIFICATIONS_LOG_LEVEL":            "debug",
		"NOTIFICATIONS_LOG_JSON":             "true",
		"NOTIFICATIONS_CORS_ALLOWED_ORIGINS": "https://app.example.com, tauri://localhost,",
		"NOTIFICATIONS_FAMILY_ADDR":          "http://family:9090",
		"NOTIFICATIONS_EXPO_URL":             "https://push.example.com",
		"NOTIFICATIONS_EXPO_ACCESS_TOKEN":    "pin-token",
		"NOTIFICATIONS_RECEIPT_INTERVAL":     "1m",
		"NOTIFICATIONS_RECEIPT_DELAY":        "-5m",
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
		NATSURL:            "nats://nats:4222",
		JWKSURL:            "http://auth/jwks",
		Issuer:             "issuer-x",
		Audience:           "audience-x",
		LogLevel:           "debug",
		LogJSON:            true,
		CORSAllowedOrigins: []string{"https://app.example.com", "tauri://localhost"},
		FamilyAddr:         "http://family:9090",
		ExpoURL:            "https://push.example.com",
		ExpoAccessToken:    "pin-token",
		ReceiptInterval:    time.Minute,
		ReceiptDelay:       -5 * time.Minute,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}
