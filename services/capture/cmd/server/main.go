package main

import (
	"context"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/capture/v1/capturev1connect"
	dbcapture "github.com/nnc/family-manager/services/capture/db"
	"github.com/nnc/family-manager/services/capture/internal/config"
	"github.com/nnc/family-manager/services/capture/internal/crypto"
	dbfs "github.com/nnc/family-manager/services/capture/internal/db"
	"github.com/nnc/family-manager/services/capture/internal/handler"
	"github.com/nnc/family-manager/services/capture/internal/members"
	"github.com/nnc/family-manager/services/capture/internal/retention"
	"github.com/nnc/family-manager/services/capture/internal/store"
)

var healthcheck = flag.Bool("healthcheck", false,
	"probe this container's own /healthz over loopback and exit")

var migrateOnly = flag.Bool("migrate", false, "apply database migrations and exit")

func main() {
	flag.Parse()

	if *healthcheck {
		if err := probe(); err != nil {
			fmt.Fprintln(os.Stderr, "healthcheck:", err)
			os.Exit(1)
		}
		return
	}

	if err := run(); err != nil {
		slog.Error("fatal", slog.String("error", err.Error()))
		os.Exit(1)
	}
}

func probe() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	return rpc.Probe(cfg.HTTPPort, 0)
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	log := logger.New(logger.Options{Service: "capture", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "capture", log)()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, database.Config{URL: cfg.DatabaseURL, MaxConns: cfg.DBMaxConns})
	if err != nil {
		return fmt.Errorf("capture: connect database: %w", err)
	}
	defer pool.Close()
	health := database.NewHealth(pool)

	applied, err := database.RunMigrations(ctx, pool, cfg.MigrateMode, *migrateOnly, dbfs.Migrations, dbfs.MigrationsDir)
	if err != nil {
		return fmt.Errorf("capture: apply database migrations: %w", err)
	}
	if len(applied) > 0 {
		log.Info("migrations applied", slog.Any("versions", applied))
	}
	if *migrateOnly {
		return nil
	}

	box, err := crypto.NewBox(base64.StdEncoding.EncodeToString(cfg.SealKey))
	if err != nil {
		return fmt.Errorf("capture: create seal box: %w", err)
	}

	bus, err := events.Connect(events.Config{URL: cfg.NATSURL, Name: "capture", RetryOnFailedConnect: true})
	if err != nil {
		return fmt.Errorf("capture: connect event bus: %w", err)
	}
	defer bus.Close()

	st := store.New(pool)
	memberJoined := members.NewMemberJoined(st, log)
	memberRemoved := members.NewMemberRemoved(st, log)
	stopMembers := events.SubscribeEventually(ctx, log, func(ctx context.Context) (func(), error) {
		return subscribeMembers(ctx, bus, memberJoined.Handle, memberRemoved.Handle)
	})
	defer stopMembers()

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  cfg.JWKSURL,
		Issuer:   cfg.Issuer,
		Audience: cfg.Audience,
	})
	if err != nil {
		return err
	}

	h := handler.New(handler.Options{
		Queries: st.Queries(),
		Tx:      st,
		Box:     box,
		Log:     log,
	})
	purger := retention.New(retention.Options{
		Queries:  st.Queries(),
		Members:  retention.NewMemberLister(dbcapture.New(pool)),
		Interval: cfg.PurgeInterval,
	})
	errC := make(chan error, 3)
	retentionCtx, cancelRetention := context.WithCancel(ctx)
	retentionDone := startRetentionWorker(retentionCtx, purger, errC)
	defer func() {
		cancelRetention()
		<-retentionDone
	}()

	publicSrv := newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))
	internalSrv := newServer(cfg.GRPCPort, internalMux(health, log))

	serve := func(srv *http.Server, name string) {
		log.Info("listening", slog.String("listener", name), slog.String("addr", srv.Addr))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errC <- fmt.Errorf("%s listener: %w", name, err)
		}
	}
	go serve(publicSrv, "public")
	go serve(internalSrv, "internal")

	select {
	case err := <-errC:
		return err
	case <-ctx.Done():
		log.Info("shutting down")
		health.Drain()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := publicSrv.Shutdown(shutdownCtx); err != nil {
			return err
		}
		return internalSrv.Shutdown(shutdownCtx)
	}
}

func subscribeMembers(ctx context.Context, bus *events.Bus, joined, removed events.Handler) (func(), error) {
	if err := bus.EnsureStream(ctx, "family"); err != nil {
		return nil, fmt.Errorf("capture: ensure family event stream: %w", err)
	}
	stopJoins, err := bus.Subscribe(ctx, events.SubjectFamilyMemberJoined, "capture-member-joined", joined)
	if err != nil {
		return nil, fmt.Errorf("capture: subscribe to member joins: %w", err)
	}
	stopRemovals, err := bus.Subscribe(ctx, events.SubjectFamilyMemberRemoved, "capture-member-removed", removed)
	if err != nil {
		stopJoins()
		return nil, fmt.Errorf("capture: subscribe to member removal: %w", err)
	}
	return func() {
		stopRemovals()
		stopJoins()
	}, nil
}

type retentionRunner interface {
	Run(context.Context) error
}

func startRetentionWorker(ctx context.Context, worker retentionRunner, errC chan<- error) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		if err := worker.Run(ctx); err != nil && ctx.Err() == nil {
			wrapped := fmt.Errorf("capture retention worker: %w", err)
			select {
			case errC <- wrapped:
			case <-ctx.Done():
			}
		}
	}()
	return done
}

func publicMux(h capturev1connect.CaptureServiceHandler, verifier *fmauth.Verifier, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := capturev1connect.NewCaptureServiceHandler(
		h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), fmauth.Interceptor(verifier), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
	database.RegisterProbes(mux, pool)
	return mux
}

func internalMux(pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("GET "+rpc.MetricsPath, rpc.MetricsHandler())
	database.RegisterProbes(mux, pool)
	return mux
}

const maxRequestBytes = 1 << 20

func newServer(port string, root http.Handler) *http.Server {
	return &http.Server{
		Addr:              fmt.Sprintf(":%s", port),
		Handler:           root,
		Protocols:         h1AndUnencryptedH2(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
}

func h1AndUnencryptedH2() *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	p.SetUnencryptedHTTP2(true)
	return p
}
