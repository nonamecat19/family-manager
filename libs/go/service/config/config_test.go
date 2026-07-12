package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
)

var prefixes = []string{"FAMILY", "FINANCE", "RECIPES", "NOTIFICATIONS", "CAPTURE", "TASKS", "NOTES", "TELEGRAM", "PIN"}

var keys = []string{
	"DATABASE_URL", "DB_MAX_CONNS", "MIGRATE_MODE", "HTTP_PORT", "GRPC_PORT", "NATS_URL", "JWKS_URL",
	"ISSUER", "AUDIENCE", "LOG_LEVEL", "LOG_JSON", "CORS_ALLOWED_ORIGINS",
	"STORAGE_PROVIDER", "STORAGE_ENDPOINT", "STORAGE_ACCESS_KEY", "STORAGE_SECRET_KEY", "STORAGE_USE_SSL",
	"STORAGE_BUCKET", "STORAGE_PUBLIC_URL", "ATTACHMENTS_BUCKET", "DB_URL", "DB_USER", "DB_PASSWORD",
	"RECEIPT_INTERVAL", "SEAL_KEY", "SEAL_KEY_FILE", "RETENTION", "PURGE_INTERVAL", "TOKEN_KEY", "TOKEN_KEY_FILE",
}

func setEnv(t *testing.T, set map[string]string) {
	t.Helper()
	for _, p := range prefixes {
		for _, k := range keys {
			t.Setenv(p+"_"+k, "")
		}
	}
	for _, k := range keys {
		t.Setenv(k, "")
	}
	for k, v := range set {
		t.Setenv(k, v)
	}
}

func standard(prefix string) (Common, error) {
	return LoadCommon(viper.New(), prefix, Defaults{Values: Standard(), Required: StandardRequired()})
}

const origins = "want scheme://host[:port] in lower case, scheme http, https or tauri, no wildcard, path or default port"

func TestLoadCommonErrorTextPerPrefix(t *testing.T) {
	for _, prefix := range []string{"FAMILY", "FINANCE", "RECIPES", "TASKS"} {
		minimal := map[string]string{prefix + "_DATABASE_URL": "postgres://pin@db/pin", prefix + "_JWKS_URL": "http://auth/jwks"}
		with := func(k, v string) map[string]string {
			env := map[string]string{k: v}
			for mk, mv := range minimal {
				env[mk] = mv
			}
			return env
		}
		cases := []struct {
			name string
			env  map[string]string
			want string
		}{
			{"empty", map[string]string{}, "config: " + prefix + "_DATABASE_URL is required"},
			{"unprefixed keys are ignored", map[string]string{"DATABASE_URL": "postgres://x", "JWKS_URL": "http://auth/jwks"},
				"config: " + prefix + "_DATABASE_URL is required"},
			{"pool size before the database url", map[string]string{prefix + "_DB_MAX_CONNS": "0"},
				`config: ` + prefix + `_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
			{"non-numeric pool size", with(prefix+"_DB_MAX_CONNS", "many"),
				`config: ` + prefix + `_DB_MAX_CONNS: database: pool size "many" is not a positive integer`},
			{"migrate mode before the database url", map[string]string{prefix + "_MIGRATE_MODE": "sideways"},
				`config: ` + prefix + `_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"`},
			{"jwks url", map[string]string{prefix + "_DATABASE_URL": "postgres://x"}, "config: " + prefix + "_JWKS_URL is required"},
			{"cors wildcard", with(prefix+"_CORS_ALLOWED_ORIGINS", "*"),
				`config: ` + prefix + `_CORS_ALLOWED_ORIGINS: "*" is not an origin: ` + origins},
			{"cors default port", with(prefix+"_CORS_ALLOWED_ORIGINS", "https://app.example.com:443"),
				`config: ` + prefix + `_CORS_ALLOWED_ORIGINS: "https://app.example.com:443" is not an origin: ` + origins},
		}
		for _, c := range cases {
			t.Run(prefix+"/"+c.name, func(t *testing.T) {
				setEnv(t, c.env)
				got, err := standard(prefix)
				if err == nil || err.Error() != c.want {
					t.Fatalf("error = %v, want %q", err, c.want)
				}
				if !reflect.DeepEqual(got, Common{}) {
					t.Fatalf("a failed load returned %+v", got)
				}
			})
		}
	}
}

func TestLoadCommonStandardDefaults(t *testing.T) {
	setEnv(t, map[string]string{"FAMILY_DATABASE_URL": "postgres://pin@db/pin", "FAMILY_JWKS_URL": "http://auth:8080/.well-known/jwks.json"})
	got, err := standard("FAMILY")
	if err != nil {
		t.Fatal(err)
	}
	want := Common{
		DatabaseURL: "postgres://pin@db/pin",
		MigrateMode: database.MigrationApply,
		HTTPPort:    "8080",
		GRPCPort:    "9090",
		NATSURL:     "nats://localhost:4222",
		JWKSURL:     "http://auth:8080/.well-known/jwks.json",
		Issuer:      "family-manager",
		Audience:    "family-manager",
		LogLevel:    "info",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("defaults:\n got %#v\nwant %#v", got, want)
	}
}

func TestLoadCommonEveryKey(t *testing.T) {
	setEnv(t, map[string]string{
		"FINANCE_DATABASE_URL":         "postgres://full@db/full",
		"FINANCE_DB_MAX_CONNS":         "7",
		"FINANCE_MIGRATE_MODE":         "verify",
		"FINANCE_HTTP_PORT":            "18080",
		"FINANCE_GRPC_PORT":            "19090",
		"FINANCE_NATS_URL":             "nats://bus:4222",
		"FINANCE_JWKS_URL":             "http://auth/jwks",
		"FINANCE_ISSUER":               "issuer",
		"FINANCE_AUDIENCE":             "audience",
		"FINANCE_LOG_LEVEL":            "debug",
		"FINANCE_LOG_JSON":             "true",
		"FINANCE_CORS_ALLOWED_ORIGINS": "https://a.example.com, http://localhost:8081",
	})
	got, err := standard("FINANCE")
	if err != nil {
		t.Fatal(err)
	}
	want := Common{
		DatabaseURL:        "postgres://full@db/full",
		DBMaxConns:         7,
		MigrateMode:        database.MigrationVerify,
		HTTPPort:           "18080",
		GRPCPort:           "19090",
		NATSURL:            "nats://bus:4222",
		JWKSURL:            "http://auth/jwks",
		Issuer:             "issuer",
		Audience:           "audience",
		LogLevel:           "debug",
		LogJSON:            true,
		CORSAllowedOrigins: []string{"https://a.example.com", "http://localhost:8081"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("every key:\n got %#v\nwant %#v", got, want)
	}
}

func loadNotifications() (Common, time.Duration, error) {
	values := Merge(Standard(), map[string]any{"RECEIPT_INTERVAL": 5 * time.Minute})
	delete(values, "GRPC_PORT")
	var interval time.Duration
	c, err := LoadCommon(viper.New(), "NOTIFICATIONS", Defaults{
		Values:   values,
		Required: StandardRequired(),
		Validate: func(v *viper.Viper) error {
			interval = v.GetDuration("RECEIPT_INTERVAL")
			if interval <= 0 {
				return fmt.Errorf("config: NOTIFICATIONS_RECEIPT_INTERVAL must be positive")
			}
			return nil
		},
	})
	return c, interval, err
}

func TestLoadCommonServiceChecksRunBetweenRequiredKeysAndCORS(t *testing.T) {
	minimal := map[string]string{"NOTIFICATIONS_DATABASE_URL": "postgres://x", "NOTIFICATIONS_JWKS_URL": "http://auth/jwks"}
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"jwks before the service check", map[string]string{"NOTIFICATIONS_DATABASE_URL": "postgres://x", "NOTIFICATIONS_RECEIPT_INTERVAL": "0s"},
			"config: NOTIFICATIONS_JWKS_URL is required"},
		{"service check before cors", map[string]string{"NOTIFICATIONS_DATABASE_URL": "postgres://x", "NOTIFICATIONS_JWKS_URL": "http://auth/jwks",
			"NOTIFICATIONS_RECEIPT_INTERVAL": "-1m", "NOTIFICATIONS_CORS_ALLOWED_ORIGINS": "*"},
			"config: NOTIFICATIONS_RECEIPT_INTERVAL must be positive"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			setEnv(t, c.env)
			if _, _, err := loadNotifications(); err == nil || err.Error() != c.want {
				t.Fatalf("error = %v, want %q", err, c.want)
			}
		})
	}
	t.Run("a service without a grpc listener has no grpc default", func(t *testing.T) {
		setEnv(t, minimal)
		c, interval, err := loadNotifications()
		if err != nil {
			t.Fatal(err)
		}
		if c.GRPCPort != "" || c.HTTPPort != "8080" || interval != 5*time.Minute {
			t.Fatalf("grpc=%q http=%q interval=%v", c.GRPCPort, c.HTTPPort, interval)
		}
	})
}

func loadCapture() (Common, []byte, error) {
	var key []byte
	c, err := LoadCommon(viper.New(), "CAPTURE", Defaults{
		Values:   Merge(Standard(), map[string]any{"RETENTION": "2160h", "PURGE_INTERVAL": "1h"}),
		Required: StandardRequired(),
		Validate: func(v *viper.Viper) error {
			raw := strings.TrimSpace(v.GetString("SEAL_KEY"))
			if fromFile, ok, err := SecretFile(v, "CAPTURE", "SEAL_KEY"); err != nil {
				return err
			} else if ok {
				raw = fromFile
			}
			if raw == "" {
				return errors.New("config: CAPTURE_SEAL_KEY is required (openssl rand -base64 32)")
			}
			decoded, err := base64.StdEncoding.DecodeString(raw)
			if err != nil || len(decoded) != 32 {
				return errors.New("config: CAPTURE_SEAL_KEY must be 32 bytes, base64 (openssl rand -base64 32)")
			}
			key = decoded
			if v.GetDuration("RETENTION") <= 0 || v.GetDuration("PURGE_INTERVAL") <= 0 {
				return errors.New("config: CAPTURE_RETENTION and CAPTURE_PURGE_INTERVAL must be positive")
			}
			return nil
		},
	})
	return c, key, err
}

func TestSecretFile(t *testing.T) {
	const seal = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
	dir := t.TempDir()
	path := filepath.Join(dir, "seal.key")
	if err := os.WriteFile(path, []byte("  "+seal+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	minimal := map[string]string{"CAPTURE_DATABASE_URL": "postgres://x", "CAPTURE_JWKS_URL": "http://auth/jwks"}
	with := func(k, v string) map[string]string {
		env := map[string]string{k: v}
		for mk, mv := range minimal {
			env[mk] = mv
		}
		return env
	}

	t.Run("missing file", func(t *testing.T) {
		setEnv(t, with("CAPTURE_SEAL_KEY_FILE", "/nonexistent/pin/seal.key"))
		_, _, err := loadCapture()
		want := "config: read CAPTURE_SEAL_KEY_FILE: open /nonexistent/pin/seal.key: no such file or directory"
		if err == nil || err.Error() != want {
			t.Fatalf("error = %v, want %q", err, want)
		}
	})
	t.Run("file wins over the variable and is trimmed", func(t *testing.T) {
		env := with("CAPTURE_SEAL_KEY_FILE", path)
		env["CAPTURE_SEAL_KEY"] = "c2hvcnQ="
		setEnv(t, env)
		_, key, err := loadCapture()
		if err != nil || len(key) != 32 || key[31] != 31 {
			t.Fatalf("key=%v err=%v", key, err)
		}
	})
	t.Run("seal key missing", func(t *testing.T) {
		setEnv(t, minimal)
		_, _, err := loadCapture()
		if err == nil || err.Error() != "config: CAPTURE_SEAL_KEY is required (openssl rand -base64 32)" {
			t.Fatalf("error = %v", err)
		}
	})
	t.Run("no file variable", func(t *testing.T) {
		setEnv(t, nil)
		value, ok, err := SecretFile(New("CAPTURE", nil), "CAPTURE", "SEAL_KEY")
		if value != "" || ok || err != nil {
			t.Fatalf("value=%q ok=%v err=%v", value, ok, err)
		}
	})
}

func notesDatabaseURL(v *viper.Viper) (string, error) {
	plain := strings.TrimSpace(v.GetString("DATABASE_URL"))
	if plain != "" {
		u, err := url.Parse(plain)
		if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "" {
			return "", errors.New("config: NOTES_DATABASE_URL is not a postgres:// URL")
		}
		return plain, nil
	}
	jdbc := strings.TrimSpace(v.GetString("DB_URL"))
	const prefix = "jdbc:postgresql://"
	if !strings.HasPrefix(jdbc, prefix) {
		return "", fmt.Errorf("config: NOTES_DB_URL must start with %s, or set NOTES_DATABASE_URL", prefix)
	}
	if v.GetString("DB_PASSWORD") == "" {
		return "", errors.New("config: NOTES_DB_PASSWORD is required with NOTES_DB_URL")
	}
	u, err := url.Parse("postgres://" + strings.TrimPrefix(jdbc, prefix))
	if err != nil || u.Host == "" {
		return "", errors.New("config: NOTES_DB_URL is not jdbc:postgresql://host[:port]/database[?params]")
	}
	u.User = url.UserPassword(v.GetString("DB_USER"), v.GetString("DB_PASSWORD"))
	return u.String(), nil
}

func loadNotes() (Common, Storage, Storage, error) {
	v := viper.New()
	c, err := LoadCommon(v, "NOTES", Defaults{
		Values: map[string]any{
			"DB_URL": "jdbc:postgresql://localhost:5432/notes", "DB_USER": "postgres", "DB_MAX_CONNS": "10",
			"HTTP_PORT": "8080", "GRPC_PORT": "9090", "LOG_LEVEL": "info", "LOG_JSON": false,
			"JWKS_URL":         "http://auth:8080/.well-known/jwks.json",
			"STORAGE_PROVIDER": "minio", "STORAGE_USE_SSL": false,
			"STORAGE_BUCKET": "notes", "ATTACHMENTS_BUCKET": "notes-attachments",
		},
		Required:    []string{"JWKS_URL"},
		Trim:        []string{"NATS_URL", "JWKS_URL", "ISSUER", "AUDIENCE", "DB_MAX_CONNS"},
		DatabaseURL: notesDatabaseURL,
	})
	if err != nil {
		return Common{}, Storage{}, Storage{}, err
	}
	return c, ReadStorage(v, "STORAGE_BUCKET"), ReadStorage(v, "ATTACHMENTS_BUCKET"), nil
}

func TestLoadCommonNotesShape(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"database url resolved before the pool size", map[string]string{"NOTES_DB_MAX_CONNS": "0"},
			"config: NOTES_DB_PASSWORD is required with NOTES_DB_URL"},
		{"bad postgres url", map[string]string{"NOTES_DATABASE_URL": "mysql://x/y"}, "config: NOTES_DATABASE_URL is not a postgres:// URL"},
		{"pool size is trimmed", map[string]string{"NOTES_DB_PASSWORD": "pw", "NOTES_DB_MAX_CONNS": " 0 "},
			`config: NOTES_DB_MAX_CONNS: database: pool size "0" is not a positive integer`},
		{"a blank jwks url is missing", map[string]string{"NOTES_DB_PASSWORD": "pw", "NOTES_JWKS_URL": "   "},
			"config: NOTES_JWKS_URL is required"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			setEnv(t, c.env)
			if _, _, _, err := loadNotes(); err == nil || err.Error() != c.want {
				t.Fatalf("error = %v, want %q", err, c.want)
			}
		})
	}

	t.Run("defaults", func(t *testing.T) {
		setEnv(t, map[string]string{"NOTES_DB_PASSWORD": "pw", "NOTES_NATS_URL": " nats://bus:4222 "})
		c, notes, attachments, err := loadNotes()
		if err != nil {
			t.Fatal(err)
		}
		want := Common{
			DatabaseURL: "postgres://postgres:pw@localhost:5432/notes",
			DBMaxConns:  10,
			MigrateMode: database.MigrationApply,
			HTTPPort:    "8080",
			GRPCPort:    "9090",
			NATSURL:     "nats://bus:4222",
			JWKSURL:     "http://auth:8080/.well-known/jwks.json",
			LogLevel:    "info",
		}
		if !reflect.DeepEqual(c, want) {
			t.Fatalf("common:\n got %#v\nwant %#v", c, want)
		}
		if notes.Bucket != "notes" || attachments.Bucket != "notes-attachments" || notes.Provider != "minio" {
			t.Fatalf("storage = %+v and %+v", notes, attachments)
		}
	})
}

func TestReadStorage(t *testing.T) {
	setEnv(t, map[string]string{
		"RECIPES_STORAGE_ENDPOINT":   "minio:9000",
		"RECIPES_STORAGE_ACCESS_KEY": "access",
		"RECIPES_STORAGE_SECRET_KEY": "secret",
		"RECIPES_STORAGE_USE_SSL":    "true",
		"RECIPES_STORAGE_PUBLIC_URL": "https://cdn.example.com",
	})
	v := New("RECIPES", map[string]any{"STORAGE_PROVIDER": "minio", "STORAGE_BUCKET": "recipes", "STORAGE_USE_SSL": false})
	got := ReadStorage(v, "STORAGE_BUCKET")
	want := Storage{Provider: "minio", Endpoint: "minio:9000", AccessKey: "access", SecretKey: "secret", UseSSL: true,
		Bucket: "recipes", PublicURL: "https://cdn.example.com"}
	if got != want {
		t.Fatalf("storage:\n got %#v\nwant %#v", got, want)
	}
}

func TestPrimitivesForATelegramShapedLoader(t *testing.T) {
	setEnv(t, map[string]string{"TELEGRAM_DB_MAX_CONNS": "0"})
	v := New("TELEGRAM", map[string]any{"HTTP_PORT": "8080"})
	if _, err := MaxConns(v, "TELEGRAM"); err == nil ||
		err.Error() != `config: TELEGRAM_DB_MAX_CONNS: database: pool size "0" is not a positive integer` {
		t.Fatalf("max conns error = %v", err)
	}
	t.Setenv("TELEGRAM_MIGRATE_MODE", "sideways")
	if _, err := MigrateMode(v, "TELEGRAM"); err == nil ||
		err.Error() != `config: TELEGRAM_MIGRATE_MODE: database: migrate mode "sideways" is neither "apply" nor "verify"` {
		t.Fatalf("migrate mode error = %v", err)
	}
	if err := Require("TELEGRAM", "DATABASE_URL", v.GetString("DATABASE_URL")); err == nil ||
		err.Error() != "config: TELEGRAM_DATABASE_URL is required" {
		t.Fatalf("require error = %v", err)
	}
	if v.GetString("HTTP_PORT") != "8080" {
		t.Fatalf("http port = %q", v.GetString("HTTP_PORT"))
	}
}

func TestSkipCORS(t *testing.T) {
	setEnv(t, map[string]string{"PIN_DATABASE_URL": "postgres://x", "PIN_CORS_ALLOWED_ORIGINS": "*"})
	c, err := LoadCommon(viper.New(), "PIN", Defaults{Required: []string{"DATABASE_URL"}, SkipCORS: true})
	if err != nil || c.CORSAllowedOrigins != nil {
		t.Fatalf("origins=%v err=%v", c.CORSAllowedOrigins, err)
	}
}

func TestMergeDoesNotChangeItsInputs(t *testing.T) {
	base := Standard()
	merged := Merge(base, map[string]any{"HTTP_PORT": "1"})
	if base["HTTP_PORT"] != "8080" || merged["HTTP_PORT"] != "1" || merged["GRPC_PORT"] != "9090" {
		t.Fatalf("base=%v merged=%v", base, merged)
	}
	if got := Merge(nil, map[string]any{"A": 1}); got["A"] != 1 {
		t.Fatalf("merge into nil = %v", got)
	}
}
