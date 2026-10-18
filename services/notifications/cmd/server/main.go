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
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/serve"
	"github.com/nnc/family-manager/sdk/go/notifications/v1/notificationsv1connect"
	"github.com/nnc/family-manager/services/notifications/internal/config"
	dbfs "github.com/nnc/family-manager/services/notifications/internal/db"
	"github.com/nnc/family-manager/services/notifications/internal/expo"
	"github.com/nnc/family-manager/services/notifications/internal/family"
	"github.com/nnc/family-manager/services/notifications/internal/handler"
	"github.com/nnc/family-manager/services/notifications/internal/notify"
	"github.com/nnc/family-manager/services/notifications/internal/store"
)

const maxRequestBytes = 64 << 10

const settingsTTL = time.Minute

var healthcheck = serve.HealthcheckFlag(flag.CommandLine)

var migrateOnly = flag.Bool("migrate", false, "apply database migrations and exit")

var newServer = serve.NewServer

var consumedDomains = []string{"family", "finance", "recipes", "tasks", "notes"}

func main() {
	flag.Parse()

	if *healthcheck {
		if code := serve.Healthcheck(os.Stderr, httpPort); code != 0 {
			os.Exit(code)
		}
		return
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

	log := logger.New(logger.Options{Service: "notifications", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "notifications", log)()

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

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  cfg.JWKSURL,
		Issuer:   cfg.Issuer,
		Audience: cfg.Audience,
	})
	if err != nil {
		return err
	}

	st := store.New(pool)
	families := family.New(cfg.FamilyAddr, 0)
	notifier := notify.New(notify.Options{
		Queries:      st.Queries(),
		Sender:       expo.New(cfg.ExpoURL, cfg.ExpoAccessToken, 0),
		Families:     families,
		Settings:     family.NewSettingsCache(families, settingsTTL),
		Log:          log,
		ReceiptDelay: cfg.ReceiptDelay,
	})

	bus, err := serve.ConnectBus(ctx, serve.BusConfig{URL: cfg.NATSURL, Name: "notifications", Required: true}, log)
	if err != nil {
		return err
	}
	defer bus.Close()
	workCtx, stopWork := context.WithCancel(ctx)
	var background sync.WaitGroup
	defer func() {
		stopWork()
		background.Wait()
	}()
	stopConsumers := events.SubscribeEventually(ctx, log, func(ctx context.Context) (func(), error) {
		for _, domain := range consumedDomains {
			if err := bus.EnsureStream(ctx, domain); err != nil {
				return nil, err
			}
		}
		return notifier.Subscribe(ctx, bus)
	})
	defer stopConsumers()
	background.Go(func() { notifier.RunReceipts(workCtx, cfg.ReceiptInterval) })

	h := handler.New(handler.Options{Queries: st.Queries(), Tx: st, Log: log})
	return serve.Run(ctx, serve.Options{
		Listeners: []serve.Listener{
			{Name: "public", Server: newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))},
		},
		Log:   log,
		Drain: health.Drain,
	})
}

func publicMux(h *handler.Handler, verifier *fmauth.Verifier, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := notificationsv1connect.NewNotificationsServiceHandler(
		h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), fmauth.Interceptor(verifier), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
	database.RegisterProbes(mux, pool)
	mux.Handle("GET "+rpc.MetricsPath, rpc.MetricsHandler())
	return mux
}
