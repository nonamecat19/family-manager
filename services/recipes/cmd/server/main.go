package main

import (
	"context"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/serve"
	"github.com/nnc/family-manager/libs/go/storage"
	"github.com/nnc/family-manager/sdk/go/recipes/v1/recipesv1connect"
	"github.com/nnc/family-manager/services/recipes/internal/config"
	dbfs "github.com/nnc/family-manager/services/recipes/internal/db"
	"github.com/nnc/family-manager/services/recipes/internal/handler"
	"github.com/nnc/family-manager/services/recipes/internal/members"
	"github.com/nnc/family-manager/services/recipes/internal/outbox"
	"github.com/nnc/family-manager/services/recipes/internal/store"
)

var healthcheck = serve.HealthcheckFlag(flag.CommandLine)

var migrateOnly = flag.Bool("migrate", false, "apply database migrations and exit")

func main() {
	flag.Parse()

	if *healthcheck {
		os.Exit(serve.Healthcheck(os.Stderr, httpPort))
	}

	if err := run(); err != nil {
		slog.Error("fatal", slog.String("error", err.Error()))
		os.Exit(1)
	}
}

func httpPort() (string, error) {
	cfg, err := config.Load()
	if err != nil {
		return "", err
	}
	return cfg.HTTPPort, nil
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	log := logger.New(logger.Options{Service: "recipes", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "recipes", log)()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, database.Config{URL: cfg.DatabaseURL, MaxConns: cfg.DBMaxConns})
	if err != nil {
		return err
	}
	defer pool.Close()
	health := database.NewHealth(pool)

	applied, err := database.RunMigrations(ctx, pool, cfg.MigrateMode, *migrateOnly, dbfs.Migrations, dbfs.MigrationsDir)
	if err != nil {
		return err
	}
	if len(applied) > 0 {
		log.Info("migrations applied", slog.Any("versions", applied))
	}
	if *migrateOnly {
		return nil
	}

	bus, err := serve.ConnectBus(ctx, serve.BusConfig{URL: cfg.NATSURL, Name: "recipes", Stream: "recipes"}, log)
	if err != nil {
		return err
	}
	if bus != nil {
		defer bus.Close()
	}

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  cfg.JWKSURL,
		Issuer:   cfg.Issuer,
		Audience: cfg.Audience,
	})
	if err != nil {
		return err
	}

	images, err := imagesOrNil(ctx, cfg, log)
	if err != nil {
		return err
	}

	st := store.New(pool)
	h := handler.New(handler.Options{
		Queries:     st.Queries(),
		Tx:          st,
		Images:      images,
		ImageBucket: cfg.StorageBucket,
		Log:         log,
	})
	var relay *outbox.Relay
	var relayDone chan struct{}
	if bus != nil {
		projection := members.New(st.Queries(), log)
		stopMembers := events.SubscribeEventually(ctx, log, func(ctx context.Context) (func(), error) {
			return projection.Subscribe(ctx, bus)
		})
		defer stopMembers()
		relay = outbox.New(st, bus, log)
		relayDone = make(chan struct{})
		go func() {
			defer close(relayDone)
			relay.Run(ctx)
		}()
	}

	workCtx, stopWork := context.WithCancel(ctx)
	var background sync.WaitGroup
	defer func() {
		stopWork()
		background.Wait()
	}()
	background.Go(func() {
		rpc.SampleBacklog(workCtx, rpc.WorkerRecipesOutbox, 0, st.Queries().OldestUnpublishedRecipeEventAge)
	})

	publicSrv := newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))
	internalSrv := newServer(cfg.GRPCPort, internalMux(h, health, log))

	var afterShutdown []func(context.Context)
	if relayDone != nil {
		afterShutdown = append(afterShutdown, func(shutdownCtx context.Context) {
			<-relayDone
			if err := relay.Drain(shutdownCtx); err != nil {
				log.Warn("recipes outbox not drained, rows stay queued", slog.String("error", err.Error()))
			}
		})
	}
	return serve.Run(ctx, serve.Options{
		Listeners: []serve.Listener{
			{Name: "public", Server: publicSrv},
			{Name: "internal", Server: internalSrv},
		},
		Log: log,
		OnListenerError: func() {
			stop()
			if relayDone != nil {
				<-relayDone
			}
		},
		Drain:         health.Drain,
		AfterShutdown: afterShutdown,
	})
}

func publicMux(h *handler.Handler, verifier *fmauth.Verifier, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := recipesv1connect.NewRecipesServiceHandler(
		h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), fmauth.Interceptor(verifier), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
	database.RegisterProbes(mux, pool)
	return mux
}

func internalMux(h *handler.Handler, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := recipesv1connect.NewRecipesServiceHandler(h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
	mux.Handle("GET "+rpc.MetricsPath, rpc.MetricsHandler())
	database.RegisterProbes(mux, pool)
	return mux
}

const maxRequestBytes = 16 << 20

var newServer = serve.NewServer

func imagesOrNil(ctx context.Context, cfg *config.Config, log *slog.Logger) (handler.ImageStore, error) {
	if cfg.StorageEndpoint == "" {
		log.Warn("image storage disabled: RECIPES_STORAGE_ENDPOINT not set")
		return nil, nil
	}
	client, err := storage.New(storage.Config{
		Provider:  storage.Provider(cfg.StorageProvider),
		Endpoint:  cfg.StorageEndpoint,
		AccessKey: cfg.StorageAccessKey,
		SecretKey: cfg.StorageSecretKey,
		UseSSL:    cfg.StorageUseSSL,
		PublicURL: cfg.StoragePublicURL,
	})
	if err != nil {
		return nil, err
	}
	if err := client.EnsureBucket(ctx, cfg.StorageBucket); err != nil {
		return nil, err
	}
	return client, nil
}
