package config

import (
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	svcconfig "github.com/nnc/family-manager/libs/go/service/config"
)

const prefix = "FINANCE"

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

	BaseCurrency string
	Timezone     string

	InstallmentTick  time.Duration
	SubscriptionTick time.Duration

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func Load() (*Config, error) {
	v := viper.New()
	c, err := svcconfig.LoadCommon(v, prefix, svcconfig.Defaults{
		Values: svcconfig.Merge(svcconfig.Standard(), map[string]any{
			"BASE_CURRENCY":     "UAH",
			"TIMEZONE":          "Europe/Kyiv",
			"INSTALLMENT_TICK":  "1h",
			"SUBSCRIPTION_TICK": "1h",
		}),
		Required: svcconfig.StandardRequired(),
	})
	if err != nil {
		return nil, err
	}
	return &Config{
		DatabaseURL:        c.DatabaseURL,
		DBMaxConns:         c.DBMaxConns,
		MigrateMode:        c.MigrateMode,
		HTTPPort:           c.HTTPPort,
		GRPCPort:           c.GRPCPort,
		NATSURL:            c.NATSURL,
		JWKSURL:            c.JWKSURL,
		Issuer:             c.Issuer,
		Audience:           c.Audience,
		BaseCurrency:       v.GetString("BASE_CURRENCY"),
		Timezone:           v.GetString("TIMEZONE"),
		InstallmentTick:    v.GetDuration("INSTALLMENT_TICK"),
		SubscriptionTick:   v.GetDuration("SUBSCRIPTION_TICK"),
		LogLevel:           c.LogLevel,
		LogJSON:            c.LogJSON,
		CORSAllowedOrigins: c.CORSAllowedOrigins,
	}, nil
}
