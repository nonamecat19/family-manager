package config

import (
	"reflect"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/database"
)

var pinKeys = []string{
	"FAMILY_DATABASE_URL",
	"FAMILY_DB_MAX_CONNS",
	"FAMILY_MIGRATE_MODE",
	"FAMILY_HTTP_PORT",
	"FAMILY_GRPC_PORT",
	"FAMILY_NATS_URL",
	"FAMILY_JWKS_URL",
	"FAMILY_ISSUER",
	"FAMILY_AUDIENCE",
	"FAMILY_LOG_LEVEL",
	"FAMILY_LOG_JSON",
	"FAMILY_CORS_ALLOWED_ORIGINS",
	"FAMILY_INVITATION_TTL",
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
		"FAMILY_DATABASE_URL": "postgres://pin@db/pin",
		"FAMILY_JWKS_URL":     "http://auth:8080/.well-known/jwks.json",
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
		{"empty", map[string]string{}, "config: FAMILY_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
			"config: FAMILY_DATABASE_URL is required"},
		{"pool size before the database url", map[string]string{"FAMILY_DB_MAX_CONNS": "0"},
			`config: FAMILY_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"non-numeric pool size", pinWith(map[string]string{"FAMILY_DB_MAX_CONNS": "many"}),
			`config: FAMILY_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
		{"migrate mode before the database url", map[string]string{"FAMILY_MIGRATE_MODE": "sideways"},
			`config: FAMILY_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"cors wildcard", pinWith(map[string]string{"FAMILY_CORS_ALLOWED_ORIGINS": "*"}),
			`config: FAMILY_CORS_ALLOWED_ORIGINS: "*" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"cors default port", pinWith(map[string]string{"FAMILY_CORS_ALLOWED_ORIGINS": "https://app.example.com:443"}),
			`config: FAMILY_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"jwks url", map[string]string{"FAMILY_DATABASE_URL": "postgres://x"}, "config: FAMILY_JWKS_URL is required"},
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
		InvitationTTL: 7 * 24 * time.Hour,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"FAMILY_DATABASE_URL":         "postgres://full@db/full",
		"FAMILY_DB_MAX_CONNS":         "7",
		"FAMILY_MIGRATE_MODE":         "verify",
		"FAMILY_HTTP_PORT":            "18080",
		"FAMILY_GRPC_PORT":            "19090",
		"FAMILY_NATS_URL":             "nats://nats:4222",
		"FAMILY_JWKS_URL":             "http://auth/jwks",
		"FAMILY_ISSUER":               "issuer-x",
		"FAMILY_AUDIENCE":             "audience-x",
		"FAMILY_LOG_LEVEL":            "debug",
		"FAMILY_LOG_JSON":             "true",
		"FAMILY_CORS_ALLOWED_ORIGINS": "https://app.example.com, tauri://localhost,",
		"FAMILY_INVITATION_TTL":       "36h",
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
		InvitationTTL:      36 * time.Hour,
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}
