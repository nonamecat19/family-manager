package config

import (
	"encoding/base64"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	svcconfig "github.com/nnc/family-manager/libs/go/service/config"
)

const (
	prefix       = "CAPTURE"
	sealKeyBytes = 32
)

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

	SealKey []byte

	Retention     time.Duration
	PurgeInterval time.Duration

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func (c *Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("http_port", c.HTTPPort),
		slog.String("grpc_port", c.GRPCPort),
		slog.Bool("seal_key_set", len(c.SealKey) == sealKeyBytes),
		slog.Duration("retention", c.Retention),
		slog.Duration("purge_interval", c.PurgeInterval),
	)
}

func parseSealKey(raw string) ([]byte, error) {
	if raw == "" {
		return nil, fmt.Errorf("config: CAPTURE_SEAL_KEY is required (openssl rand -base64 32)")
	}
	key, err := base64.StdEncoding.DecodeString(raw)
	if err != nil || len(key) != sealKeyBytes {
		return nil, fmt.Errorf("config: CAPTURE_SEAL_KEY must be 32 bytes, base64 (openssl rand -base64 32)")
	}
	return key, nil
}

func Load() (*Config, error) {
	v := viper.New()
	var key []byte
	var retention, purgeInterval time.Duration
	common, err := svcconfig.LoadCommon(v, prefix, svcconfig.Defaults{
		Values: svcconfig.Merge(svcconfig.Standard(), map[string]any{
			"RETENTION":      "2160h",
			"PURGE_INTERVAL": "1h",
		}),
		Required: svcconfig.StandardRequired(),
		Validate: func(v *viper.Viper) error {
			rawKey := strings.TrimSpace(v.GetString("SEAL_KEY"))
			fromFile, ok, err := svcconfig.SecretFile(v, prefix, "SEAL_KEY")
			if err != nil {
				return err
			}
			if ok {
				rawKey = fromFile
			}
			parsed, err := parseSealKey(rawKey)
			if err != nil {
				return err
			}
			key = parsed
			retention = v.GetDuration("RETENTION")
			purgeInterval = v.GetDuration("PURGE_INTERVAL")
			if retention <= 0 || purgeInterval <= 0 {
				return fmt.Errorf("config: CAPTURE_RETENTION and CAPTURE_PURGE_INTERVAL must be positive")
			}
			return nil
		},
	})
	if err != nil {
		return nil, err
	}
	return &Config{
		DatabaseURL:        common.DatabaseURL,
		DBMaxConns:         common.DBMaxConns,
		MigrateMode:        common.MigrateMode,
		HTTPPort:           common.HTTPPort,
		GRPCPort:           common.GRPCPort,
		NATSURL:            common.NATSURL,
		JWKSURL:            common.JWKSURL,
		Issuer:             common.Issuer,
		Audience:           common.Audience,
		SealKey:            key,
		Retention:          retention,
		PurgeInterval:      purgeInterval,
		LogLevel:           common.LogLevel,
		LogJSON:            common.LogJSON,
		CORSAllowedOrigins: common.CORSAllowedOrigins,
	}, nil
}
