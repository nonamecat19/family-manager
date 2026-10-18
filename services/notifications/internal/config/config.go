package config

import (
	"errors"
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/service/config"
)

const prefix = "NOTIFICATIONS"

type Config struct {
	DatabaseURL string
	DBMaxConns  int32
	MigrateMode database.MigrationMode
	HTTPPort    string
	NATSURL     string
	FamilyAddr  string

	JWKSURL  string
	Issuer   string
	Audience string

	ExpoURL         string
	ExpoAccessToken string
	ReceiptInterval time.Duration
	ReceiptDelay    time.Duration

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func defaults() map[string]any {
	values := config.Merge(config.Standard(), map[string]any{
		"FAMILY_ADDR":      "http://localhost:9092",
		"EXPO_URL":         "https://exp.host/--/api/v2/push",
		"RECEIPT_INTERVAL": 5 * time.Minute,
		"RECEIPT_DELAY":    15 * time.Minute,
	})
	delete(values, "GRPC_PORT")
	return values
}

func Load() (*Config, error) {
	v := viper.New()
	c, err := config.LoadCommon(v, prefix, config.Defaults{
		Values:   defaults(),
		Required: config.StandardRequired(),
		Validate: func(v *viper.Viper) error {
			if v.GetDuration("RECEIPT_INTERVAL") <= 0 {
				return errors.New("config: " + config.Key(prefix, "RECEIPT_INTERVAL") + " must be positive")
			}
			return nil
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
		NATSURL:            c.NATSURL,
		FamilyAddr:         v.GetString("FAMILY_ADDR"),
		JWKSURL:            c.JWKSURL,
		Issuer:             c.Issuer,
		Audience:           c.Audience,
		ExpoURL:            v.GetString("EXPO_URL"),
		ExpoAccessToken:    v.GetString("EXPO_ACCESS_TOKEN"),
		ReceiptInterval:    v.GetDuration("RECEIPT_INTERVAL"),
		ReceiptDelay:       v.GetDuration("RECEIPT_DELAY"),
		LogLevel:           c.LogLevel,
		LogJSON:            c.LogJSON,
		CORSAllowedOrigins: c.CORSAllowedOrigins,
	}, nil
}
