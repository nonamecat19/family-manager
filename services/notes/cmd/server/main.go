package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/libs/go/storage"
	"github.com/nnc/family-manager/sdk/go/notes/v1/notesv1connect"
	"github.com/nnc/family-manager/services/notes/db"
	"github.com/nnc/family-manager/services/notes/internal/config"
	"github.com/nnc/family-manager/services/notes/internal/convert"
	dbfs "github.com/nnc/family-manager/services/notes/internal/db"
	"github.com/nnc/family-manager/services/notes/internal/handler"
	"github.com/nnc/family-manager/services/notes/internal/maintenance"
	"github.com/nnc/family-manager/services/notes/internal/members"
	"github.com/nnc/family-manager/services/notes/internal/outbox"
)

var healthcheck = flag.Bool("healthcheck", false,
	"probe this container's own /healthz over loopback and exit")

const maxHeaderBytes = 8 << 10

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

	log := logger.New(logger.Options{Service: "notes", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "notes", log)()
	log.Info("config", slog.Any("config", cfg))

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, database.Config{URL: cfg.DatabaseURL, MaxConns: cfg.DBMaxConns})
	if err != nil {
		return err
	}
	defer pool.Close()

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
	health := database.NewHealth(pool)

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  cfg.JWKSURL,
		Issuer:   cfg.Issuer,
		Audience: cfg.Audience,
	})
	if err != nil {
		return err
	}

	opts := handler.Options{Log: log, Now: time.Now, Membership: membership{db.New(pool)}, Pool: pool}
	var objects maintenance.Objects
	if cfg.Storage.Enabled() {
		private, err := storage.NewPrivate(storage.Config{
			Provider:  storage.Provider(cfg.Storage.Provider),
			Endpoint:  cfg.Storage.Endpoint,
			AccessKey: cfg.Storage.AccessKey,
			SecretKey: cfg.Storage.SecretKey,
			UseSSL:    cfg.Storage.UseSSL,
			PublicURL: cfg.Storage.PublicURL,
		}, cfg.Storage.AttachmentsBucket)
		if err != nil {
			return err
		}
		opts.Attachments = private
		objects = private
	}
	h := handler.New(opts)
	defer startEvents(ctx, cfg, pool, log)()
	defer startMaintenance(ctx, pool, objects, log)()

	publicSrv := newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))
	internalSrv := newServer(cfg.GRPCPort, internalMux(health))

	errc := make(chan error, 2)
	serve := func(srv *http.Server, name string) {
		log.Info("listening", slog.String("listener", name), slog.String("addr", srv.Addr))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errc <- fmt.Errorf("%s listener: %w", name, err)
		}
	}
	go serve(publicSrv, "public")
	go serve(internalSrv, "internal")

	select {
	case err := <-errc:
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

func publicMux(
	notes notesv1connect.NotesServiceHandler, verifier fmauth.TokenVerifier, pool database.Pinger, log *slog.Logger,
) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := notesv1connect.NewNotesServiceHandler(notes, append(handler.HandlerOptions(log, verifier), convert.CodecOptions()...)...)
	mux.Handle(path, svc)
	database.RegisterProbes(mux, pool)
	return mux
}

func internalMux(pool database.Pinger) *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("GET "+rpc.MetricsPath, rpc.MetricsHandler())
	database.RegisterProbes(mux, pool)
	return mux
}

func startEvents(ctx context.Context, cfg *config.Config, pool *pgxpool.Pool, log *slog.Logger) (stop func()) {
	if cfg.NATSURL == "" {
		log.Warn("events disabled: no NATS url")
		return func() {}
	}
	bus, err := events.Connect(events.Config{URL: cfg.NATSURL, Name: "notes", RetryOnFailedConnect: true})
	if err != nil {
		log.Warn("events disabled", slog.String("error", err.Error()))
		return func() {}
	}
	relayCtx, stopRelay := context.WithCancel(context.WithoutCancel(ctx))
	relayDone := make(chan struct{})
	go func() {
		defer close(relayDone)
		outbox.NewRelay(pool, bus, log).Run(relayCtx)
	}()
	stopMembers := members.NewSubscriber(members.NewProjection(pool, log), members.DialNATS(cfg.NATSURL), log).Start(ctx)
	return func() {
		stopMembers()
		stopRelay()
		<-relayDone
		bus.Close()
	}
}

func startMaintenance(ctx context.Context, pool *pgxpool.Pool, objects maintenance.Objects, log *slog.Logger) (stop func()) {
	jobsCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		maintenance.New(maintenance.Options{Pool: pool, Objects: objects, Log: log, Now: time.Now}).Run(jobsCtx)
	}()
	return func() {
		cancel()
		<-done
	}
}

type membership struct {
	q *db.Queries
}

func (m membership) Ended(ctx context.Context, family, user pgtype.UUID, generation int64) (bool, error) {
	return m.q.MembershipEnded(ctx, db.MembershipEndedParams{FamilyID: family, UserID: user, Generation: generation})
}

func newServer(port string, root http.Handler) *http.Server {
	return &http.Server{
		Addr:              fmt.Sprintf(":%s", port),
		Handler:           root,
		Protocols:         h1AndUnencryptedH2(),
		ReadHeaderTimeout: 10 * time.Second,
		MaxHeaderBytes:    maxHeaderBytes,
		IdleTimeout:       120 * time.Second,
	}
}

func h1AndUnencryptedH2() *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	p.SetUnencryptedHTTP2(true)
	return p
}
