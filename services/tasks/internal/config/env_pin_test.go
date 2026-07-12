package config

import (
	"reflect"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/database"
)

var pinKeys = []string{
	"TASKS_DATABASE_URL",
	"TASKS_DB_MAX_CONNS",
	"TASKS_MIGRATE_MODE",
	"TASKS_HTTP_PORT",
	"TASKS_GRPC_PORT",
	"TASKS_NATS_URL",
	"TASKS_JWKS_URL",
	"TASKS_ISSUER",
	"TASKS_AUDIENCE",
	"TASKS_LOG_LEVEL",
	"TASKS_LOG_JSON",
	"TASKS_CORS_ALLOWED_ORIGINS",
	"TASKS_FAMILY_ADDR",
	"TASKS_FAMILY_PUBLIC_ADDR",
	"TASKS_DEFAULT_TIMEZONE",
	"TASKS_GOOGLE_CLIENT_ID",
	"TASKS_GOOGLE_CLIENT_SECRET",
	"TASKS_GOOGLE_REDIRECT_URL",
	"TASKS_TOKEN_KEY",
	"TASKS_REMINDER_TICK",
	"TASKS_SYNC_TICK",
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
		"TASKS_DATABASE_URL":       "postgres://pin@db/pin",
		"TASKS_JWKS_URL":           "http://auth:8080/.well-known/jwks.json",
		"TASKS_FAMILY_ADDR":        "http://family:9090/",
		"TASKS_FAMILY_PUBLIC_ADDR": "http://family:8080",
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
		{"empty", map[string]string{}, "config: TASKS_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
			"config: TASKS_DATABASE_URL is required"},
		{"pool size before the database url", map[string]string{"TASKS_DB_MAX_CONNS": "0"},
			`config: TASKS_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"non-numeric pool size", pinWith(map[string]string{"TASKS_DB_MAX_CONNS": "many"}),
			`config: TASKS_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
		{"migrate mode before the database url", map[string]string{"TASKS_MIGRATE_MODE": "sideways"},
			`config: TASKS_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"cors wildcard", pinWith(map[string]string{"TASKS_CORS_ALLOWED_ORIGINS": "*"}),
			`config: TASKS_CORS_ALLOWED_ORIGINS: "*" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"cors default port", pinWith(map[string]string{"TASKS_CORS_ALLOWED_ORIGINS": "https://app.example.com:443"}),
			`config: TASKS_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"jwks url", map[string]string{"TASKS_DATABASE_URL": "postgres://x"}, "config: TASKS_JWKS_URL is required"},
		{"family addr", map[string]string{"TASKS_DATABASE_URL": "postgres://x", "TASKS_JWKS_URL": "http://auth/jwks"}, "config: TASKS_FAMILY_ADDR (family's internal listener, :9090) is required"},
		{"family addr of a slash", pinWith(map[string]string{"TASKS_FAMILY_ADDR": "/"}), "config: TASKS_FAMILY_ADDR (family's internal listener, :9090) is required"},
		{"family public addr", map[string]string{"TASKS_DATABASE_URL": "postgres://x", "TASKS_JWKS_URL": "http://auth/jwks", "TASKS_FAMILY_ADDR": "http://family:9090"}, "config: TASKS_FAMILY_PUBLIC_ADDR (family's public listener, :8080) is required"},
		{"unknown timezone", pinWith(map[string]string{"TASKS_DEFAULT_TIMEZONE": "Mars/Olympus"}), `config: TASKS_DEFAULT_TIMEZONE "Mars/Olympus": unknown time zone Mars/Olympus`},
		{"zero reminder tick", pinWith(map[string]string{"TASKS_REMINDER_TICK": "0s"}), "config: TASKS_REMINDER_TICK and TASKS_SYNC_TICK must be positive"},
		{"negative sync tick", pinWith(map[string]string{"TASKS_SYNC_TICK": "-1m"}), "config: TASKS_REMINDER_TICK and TASKS_SYNC_TICK must be positive"},
		{"google partly set", pinWith(map[string]string{"TASKS_GOOGLE_CLIENT_ID": "id"}), "config: set all of TASKS_GOOGLE_CLIENT_ID, TASKS_GOOGLE_CLIENT_SECRET, TASKS_GOOGLE_REDIRECT_URL and TASKS_TOKEN_KEY, or none of them"},
		{"google token key short", pinWith(map[string]string{"TASKS_GOOGLE_CLIENT_ID": "id", "TASKS_GOOGLE_CLIENT_SECRET": "s", "TASKS_GOOGLE_REDIRECT_URL": "https://r", "TASKS_TOKEN_KEY": "c2hvcnQ="}), "config: TASKS_TOKEN_KEY must be 32 bytes, base64 (openssl rand -base64 32)"},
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
		DatabaseURL:      "postgres://pin@db/pin",
		MigrateMode:      database.MigrationApply,
		HTTPPort:         "8080",
		GRPCPort:         "9090",
		NATSURL:          "nats://localhost:4222",
		JWKSURL:          "http://auth:8080/.well-known/jwks.json",
		Issuer:           "family-manager",
		Audience:         "family-manager",
		LogLevel:         "info",
		FamilyAddr:       "http://family:9090",
		FamilyPublicAddr: "http://family:8080",
		DefaultTimezone:  "Europe/Kyiv",
		ReminderTick:     time.Minute,
		SyncTick:         5 * time.Minute,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"TASKS_DATABASE_URL":         "postgres://full@db/full",
		"TASKS_DB_MAX_CONNS":         "7",
		"TASKS_MIGRATE_MODE":         "verify",
		"TASKS_HTTP_PORT":            "18080",
		"TASKS_GRPC_PORT":            "19090",
		"TASKS_NATS_URL":             "nats://nats:4222",
		"TASKS_JWKS_URL":             "http://auth/jwks",
		"TASKS_ISSUER":               "issuer-x",
		"TASKS_AUDIENCE":             "audience-x",
		"TASKS_LOG_LEVEL":            "debug",
		"TASKS_LOG_JSON":             "true",
		"TASKS_CORS_ALLOWED_ORIGINS": "https://app.example.com, tauri://localhost,",
		"TASKS_FAMILY_ADDR":          "http://family:9091//",
		"TASKS_FAMILY_PUBLIC_ADDR":   "http://family:8081/",
		"TASKS_DEFAULT_TIMEZONE":     "Europe/Warsaw",
		"TASKS_GOOGLE_CLIENT_ID":     " client-id ",
		"TASKS_GOOGLE_CLIENT_SECRET": " client-secret ",
		"TASKS_GOOGLE_REDIRECT_URL":  " https://tasks.example.com/oauth ",
		"TASKS_TOKEN_KEY":            " AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8= ",
		"TASKS_REMINDER_TICK":        "30s",
		"TASKS_SYNC_TICK":            "10m",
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
		FamilyAddr:         "http://family:9091/",
		FamilyPublicAddr:   "http://family:8081",
		DefaultTimezone:    "Europe/Warsaw",
		GoogleClientID:     "client-id",
		GoogleClientSecret: "client-secret",
		GoogleRedirectURL:  "https://tasks.example.com/oauth",
		TokenKey:           "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
		ReminderTick:       30 * time.Second,
		SyncTick:           10 * time.Minute,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}
