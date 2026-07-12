package config

import (
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/rpc"
)

type Common struct {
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

	CORSAllowedOrigins []string
}

type Storage struct {
	Provider  string
	Endpoint  string
	AccessKey string
	SecretKey string
	UseSSL    bool
	Bucket    string
	PublicURL string
}

type Defaults struct {
	Values      map[string]any
	Required    []string
	Trim        []string
	DatabaseURL func(v *viper.Viper) (string, error)
	Validate    func(v *viper.Viper) error
	SkipCORS    bool
}

func Standard() map[string]any {
	return map[string]any{
		"HTTP_PORT": "8080",
		"GRPC_PORT": "9090",
		"NATS_URL":  "nats://localhost:4222",
		"LOG_LEVEL": "info",
		"LOG_JSON":  false,
		"ISSUER":    "family-manager",
		"AUDIENCE":  "family-manager",
	}
}

func StandardRequired() []string {
	return []string{"DATABASE_URL", "JWKS_URL"}
}

func Merge(base map[string]any, extra map[string]any) map[string]any {
	out := maps.Clone(base)
	if out == nil {
		out = map[string]any{}
	}
	maps.Copy(out, extra)
	return out
}

func New(prefix string, values map[string]any) *viper.Viper {
	v := viper.New()
	Prepare(v, prefix, values)
	return v
}

func Prepare(v *viper.Viper, prefix string, values map[string]any) {
	v.SetEnvPrefix(prefix)
	v.AutomaticEnv()
	for _, key := range slices.Sorted(maps.Keys(values)) {
		v.SetDefault(key, values[key])
	}
}

func Key(prefix, key string) string {
	return prefix + "_" + key
}

func Require(prefix, key, value string) error {
	if value == "" {
		return fmt.Errorf("config: %s is required", Key(prefix, key))
	}
	return nil
}

func MaxConns(v *viper.Viper, prefix string) (int32, error) {
	return maxConns(v.GetString("DB_MAX_CONNS"), prefix)
}

func maxConns(raw, prefix string) (int32, error) {
	n, err := database.ParseMaxConns(raw)
	if err != nil {
		return 0, fmt.Errorf("config: %s: %w", Key(prefix, "DB_MAX_CONNS"), err)
	}
	return n, nil
}

func MigrateMode(v *viper.Viper, prefix string) (database.MigrationMode, error) {
	return migrateMode(v.GetString("MIGRATE_MODE"), prefix)
}

func migrateMode(raw, prefix string) (database.MigrationMode, error) {
	mode, err := database.ParseMigrationMode(raw)
	if err != nil {
		return "", fmt.Errorf("config: %s: %w", Key(prefix, "MIGRATE_MODE"), err)
	}
	return mode, nil
}

func AllowedOrigins(v *viper.Viper, prefix string) ([]string, error) {
	origins, err := rpc.ParseAllowedOrigins(v.GetString("CORS_ALLOWED_ORIGINS"))
	if err != nil {
		return nil, fmt.Errorf("config: %s: %w", Key(prefix, "CORS_ALLOWED_ORIGINS"), err)
	}
	return origins, nil
}

func SecretFile(v *viper.Viper, prefix, key string) (string, bool, error) {
	path := v.GetString(key + "_FILE")
	if path == "" {
		return "", false, nil
	}
	body, err := os.ReadFile(path)
	if err != nil {
		return "", false, fmt.Errorf("config: read %s: %w", Key(prefix, key+"_FILE"), err)
	}
	return strings.TrimSpace(string(body)), true, nil
}

func ReadStorage(v *viper.Viper, bucketKey string) Storage {
	return Storage{
		Provider:  v.GetString("STORAGE_PROVIDER"),
		Endpoint:  v.GetString("STORAGE_ENDPOINT"),
		AccessKey: v.GetString("STORAGE_ACCESS_KEY"),
		SecretKey: v.GetString("STORAGE_SECRET_KEY"),
		UseSSL:    v.GetBool("STORAGE_USE_SSL"),
		Bucket:    v.GetString(bucketKey),
		PublicURL: v.GetString("STORAGE_PUBLIC_URL"),
	}
}

func LoadCommon(v *viper.Viper, prefix string, d Defaults) (Common, error) {
	Prepare(v, prefix, d.Values)
	get := func(key string) string {
		value := v.GetString(key)
		if slices.Contains(d.Trim, key) {
			value = strings.TrimSpace(value)
		}
		return value
	}

	c := Common{
		HTTPPort: get("HTTP_PORT"),
		GRPCPort: get("GRPC_PORT"),
		NATSURL:  get("NATS_URL"),
		JWKSURL:  get("JWKS_URL"),
		Issuer:   get("ISSUER"),
		Audience: get("AUDIENCE"),
		LogLevel: get("LOG_LEVEL"),
		LogJSON:  v.GetBool("LOG_JSON"),
	}
	if d.DatabaseURL != nil {
		url, err := d.DatabaseURL(v)
		if err != nil {
			return Common{}, err
		}
		c.DatabaseURL = url
	} else {
		c.DatabaseURL = get("DATABASE_URL")
	}

	n, err := maxConns(get("DB_MAX_CONNS"), prefix)
	if err != nil {
		return Common{}, err
	}
	c.DBMaxConns = n
	mode, err := migrateMode(get("MIGRATE_MODE"), prefix)
	if err != nil {
		return Common{}, err
	}
	c.MigrateMode = mode

	for _, key := range d.Required {
		value := get(key)
		if key == "DATABASE_URL" {
			value = c.DatabaseURL
		}
		if err := Require(prefix, key, value); err != nil {
			return Common{}, err
		}
	}
	if d.Validate != nil {
		if err := d.Validate(v); err != nil {
			return Common{}, err
		}
	}
	if !d.SkipCORS {
		origins, err := AllowedOrigins(v, prefix)
		if err != nil {
			return Common{}, err
		}
		c.CORSAllowedOrigins = origins
	}
	return c, nil
}
