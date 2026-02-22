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
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/service/serve"
	"github.com/nnc/family-manager/sdk/go/finance/v1/financev1connect"
	"github.com/nnc/family-manager/services/finance/internal/config"
	dbfs "github.com/nnc/family-manager/services/finance/internal/db"
	"github.com/nnc/family-manager/services/finance/internal/handler"
	"github.com/nnc/family-manager/services/finance/internal/outbox"
	"github.com/nnc/family-manager/services/finance/internal/projection"
	"github.com/nnc/family-manager/services/finance/internal/scheduler"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

var healthcheck = serve.HealthcheckFlag(flag.CommandLine)

var migrateOnly = flag.Bool("migrate", false, "apply database migrations and exit")

var newServer = serve.NewServer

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

	log := logger.New(logger.Options{Service: "finance", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "finance", log)()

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

	bus, err := serve.ConnectBus(ctx, serve.BusConfig{URL: cfg.NATSURL, Name: "finance", Stream: "finance"}, log)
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

	st := store.New(pool)
	if bus != nil {
		workerCtx, stopWorker := context.WithCancel(ctx)
		workerDone := make(chan struct{})
		go func() {
			defer close(workerDone)
			outbox.New(st.Queries(), bus, log).Run(workerCtx)
		}()
		defer func() {
			stopWorker()
			<-workerDone
		}()
	}
	h := handler.New(handler.Options{
		Queries:         st.Queries(),
		Tx:              st,
		DefaultCurrency: cfg.BaseCurrency,
		DefaultTimezone: cfg.Timezone,
		Log:             log,
	})

	if bus != nil {
		projectionCtx, stopProjection := context.WithCancel(ctx)
		projectionDone := make(chan struct{})
		go func() {
			defer close(projectionDone)
			projection.NewMembers(st, log).Run(projectionCtx, bus)
		}()
		defer func() {
			stopProjection()
			<-projectionDone
		}()
	}

	workCtx, stopWork := context.WithCancel(ctx)
	var background sync.WaitGroup
	defer func() {
		stopWork()
		background.Wait()
	}()
	background.Go(func() {
		rpc.SampleBacklog(workCtx, rpc.WorkerFinanceOutbox, 0, st.Queries().OldestUnpublishedFinanceOutboxAge)
	})
	background.Go(func() { scheduler.NewInstallments(h, cfg.InstallmentTick, log).Run(workCtx) })
	background.Go(func() { scheduler.NewSubscriptions(h, cfg.SubscriptionTick, log).Run(workCtx) })
	background.Go(func() { scheduler.PurgeCommands(workCtx, h, log) })

	return serve.Run(ctx, serve.Options{
		Listeners: []serve.Listener{
			{Name: "public", Server: newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))},
			{Name: "internal", Server: newServer(cfg.GRPCPort, internalMux(h, health, log))},
		},
		Log:   log,
		Drain: health.Drain,
	})
}

func publicMux(h *handler.Handler, verifier *fmauth.Verifier, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := financev1connect.NewFinanceServiceHandler(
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
	path, svc := financev1connect.NewFinanceServiceHandler(h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
	mux.Handle("GET "+rpc.MetricsPath, rpc.MetricsHandler())
	database.RegisterProbes(mux, pool)
	return mux
}

const maxRequestBytes = 1 << 20
