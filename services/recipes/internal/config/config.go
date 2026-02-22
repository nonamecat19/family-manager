package config

import (
	"github.com/spf13/viper"

	"github.com/nnc/family-manager/libs/go/database"
	svcconfig "github.com/nnc/family-manager/libs/go/service/config"
)

const prefix = "RECIPES"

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

	StorageProvider  string
	StorageEndpoint  string
	StorageAccessKey string
	StorageSecretKey string
	StorageUseSSL    bool
	StorageBucket    string
	StoragePublicURL string

	LogLevel string
	LogJSON  bool

	CORSAllowedOrigins []string
}

func Load() (*Config, error) {
	v := viper.New()
	common, err := svcconfig.LoadCommon(v, prefix, svcconfig.Defaults{
		Values: svcconfig.Merge(svcconfig.Standard(), map[string]any{
			"STORAGE_PROVIDER": "minio",
			"STORAGE_BUCKET":   "recipes",
			"STORAGE_USE_SSL":  false,
		}),
		Required: svcconfig.StandardRequired(),
	})
	if err != nil {
		return nil, err
	}
	storage := svcconfig.ReadStorage(v, "STORAGE_BUCKET")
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
		StorageProvider:    storage.Provider,
		StorageEndpoint:    storage.Endpoint,
		StorageAccessKey:   storage.AccessKey,
		StorageSecretKey:   storage.SecretKey,
		StorageUseSSL:      storage.UseSSL,
		StorageBucket:      storage.Bucket,
		StoragePublicURL:   storage.PublicURL,
		LogLevel:           common.LogLevel,
		LogJSON:            common.LogJSON,
		CORSAllowedOrigins: common.CORSAllowedOrigins,
	}, nil
}
