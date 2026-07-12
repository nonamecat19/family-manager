package config

import (
	"reflect"
	"testing"

	"github.com/nnc/family-manager/libs/go/database"
)

var pinKeys = []string{
	"RECIPES_DATABASE_URL",
	"RECIPES_DB_MAX_CONNS",
	"RECIPES_MIGRATE_MODE",
	"RECIPES_HTTP_PORT",
	"RECIPES_GRPC_PORT",
	"RECIPES_NATS_URL",
	"RECIPES_JWKS_URL",
	"RECIPES_ISSUER",
	"RECIPES_AUDIENCE",
	"RECIPES_LOG_LEVEL",
	"RECIPES_LOG_JSON",
	"RECIPES_CORS_ALLOWED_ORIGINS",
	"RECIPES_STORAGE_PROVIDER",
	"RECIPES_STORAGE_ENDPOINT",
	"RECIPES_STORAGE_ACCESS_KEY",
	"RECIPES_STORAGE_SECRET_KEY",
	"RECIPES_STORAGE_USE_SSL",
	"RECIPES_STORAGE_BUCKET",
	"RECIPES_STORAGE_PUBLIC_URL",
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
		"RECIPES_DATABASE_URL": "postgres://pin@db/pin",
		"RECIPES_JWKS_URL":     "http://auth:8080/.well-known/jwks.json",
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
		{"empty", map[string]string{}, "config: RECIPES_DATABASE_URL is required"},
		{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
			"config: RECIPES_DATABASE_URL is required"},
		{"pool size before the database url", map[string]string{"RECIPES_DB_MAX_CONNS": "0"},
			`config: RECIPES_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"non-numeric pool size", pinWith(map[string]string{"RECIPES_DB_MAX_CONNS": "many"}),
			`config: RECIPES_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
		{"migrate mode before the database url", map[string]string{"RECIPES_MIGRATE_MODE": "sideways"},
			`config: RECIPES_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
		{"cors wildcard", pinWith(map[string]string{"RECIPES_CORS_ALLOWED_ORIGINS": "*"}),
			`config: RECIPES_CORS_ALLOWED_ORIGINS: "*" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"cors default port", pinWith(map[string]string{"RECIPES_CORS_ALLOWED_ORIGINS": "https://app.example.com:443"}),
			`config: RECIPES_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port`},
		{"jwks url", map[string]string{"RECIPES_DATABASE_URL": "postgres://x"}, "config: RECIPES_JWKS_URL is required"},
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
		GRPCPort:        "9090",
		NATSURL:         "nats://localhost:4222",
		JWKSURL:         "http://auth:8080/.well-known/jwks.json",
		Issuer:          "family-manager",
		Audience:        "family-manager",
		LogLevel:        "info",
		StorageProvider: "minio",
		StorageBucket:   "recipes",
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", cfg, want)
	}
}

func TestPinEnvEveryKey(t *testing.T) {
	pinEnv(t, map[string]string{
		"RECIPES_DATABASE_URL":         "postgres://full@db/full",
		"RECIPES_DB_MAX_CONNS":         "7",
		"RECIPES_MIGRATE_MODE":         "verify",
		"RECIPES_HTTP_PORT":            "18080",
		"RECIPES_GRPC_PORT":            "19090",
		"RECIPES_NATS_URL":             "nats://nats:4222",
		"RECIPES_JWKS_URL":             "http://auth/jwks",
		"RECIPES_ISSUER":               "issuer-x",
		"RECIPES_AUDIENCE":             "audience-x",
		"RECIPES_LOG_LEVEL":            "debug",
		"RECIPES_LOG_JSON":             "true",
		"RECIPES_CORS_ALLOWED_ORIGINS": "https://app.example.com, tauri://localhost,",
		"RECIPES_STORAGE_PROVIDER":     "s3",
		"RECIPES_STORAGE_ENDPOINT":     "s3.example.com",
		"RECIPES_STORAGE_ACCESS_KEY":   "pin-access",
		"RECIPES_STORAGE_SECRET_KEY":   "pin-secret",
		"RECIPES_STORAGE_USE_SSL":      "true",
		"RECIPES_STORAGE_BUCKET":       "pins",
		"RECIPES_STORAGE_PUBLIC_URL":   "https://cdn.example.com",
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
		StorageProvider:    "s3",
		StorageEndpoint:    "s3.example.com",
		StorageAccessKey:   "pin-access",
		StorageSecretKey:   "pin-secret",
		StorageUseSSL:      true,
		StorageBucket:      "pins",
		StoragePublicURL:   "https://cdn.example.com",
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", cfg, want)
	}
}
