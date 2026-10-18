package config

import (
	"time"

	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/service/config"
)

const prefix = "FAMILY"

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

	LogLevel string
	LogJSON  bool

	InvitationTTL time.Duration

	CORSAllowedOrigins []string
}

func Load() (*Config, error) {
	v := viper.New()
	c, err := config.LoadCommon(v, prefix, config.Defaults{
		Values:   config.Merge(config.Standard(), map[string]any{"INVITATION_TTL": 7 * 24 * time.Hour}),
		Required: config.StandardRequired(),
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
		LogLevel:           c.LogLevel,
		LogJSON:            c.LogJSON,
		InvitationTTL:      v.GetDuration("INVITATION_TTL"),
		CORSAllowedOrigins: c.CORSAllowedOrigins,
	}, nil
}
