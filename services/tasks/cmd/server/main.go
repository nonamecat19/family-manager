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
	"sync"
	"syscall"
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/logger"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/tasks/v1/tasksv1connect"
	"github.com/nnc/family-manager/services/tasks/db"
	"github.com/nnc/family-manager/services/tasks/internal/calsync"
	"github.com/nnc/family-manager/services/tasks/internal/config"
	"github.com/nnc/family-manager/services/tasks/internal/crypto"
	dbfs "github.com/nnc/family-manager/services/tasks/internal/db"
	"github.com/nnc/family-manager/services/tasks/internal/family"
	"github.com/nnc/family-manager/services/tasks/internal/gcal"
	"github.com/nnc/family-manager/services/tasks/internal/handler"
	"github.com/nnc/family-manager/services/tasks/internal/members"
	"github.com/nnc/family-manager/services/tasks/internal/schedule"
	"github.com/nnc/family-manager/services/tasks/internal/store"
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

	log := logger.New(logger.Options{Service: "tasks", Level: cfg.LogLevel, JSON: cfg.LogJSON})
	logger.SetDefault(log)
	defer logger.SetupTracing(context.Background(), "tasks", log)()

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

	bus, err := events.Connect(events.Config{URL: cfg.NATSURL, Name: "tasks", RetryOnFailedConnect: true})
	if err != nil {
		log.Warn("events disabled", slog.String("error", err.Error()))
	} else {
		defer bus.Close()
		if err := bus.EnsureStream(ctx, "tasks"); err != nil {
			log.Warn("ensure stream failed, retrying in background", slog.String("error", err.Error()))
			go bus.EnsureStreamEventually(ctx, "tasks", log)
		}
	}

	verifier, err := fmauth.NewVerifier(fmauth.VerifierConfig{
		JWKSURL:  cfg.JWKSURL,
		Issuer:   cfg.Issuer,
		Audience: cfg.Audience,
	})
	if err != nil {
		return err
	}

	familyPub := family.New(cfg.FamilyPublicAddr, cfg.FamilyAddr, 2*time.Second)
	familyInternal := family.New(cfg.FamilyAddr, cfg.FamilyAddr, 2*time.Second)

	st := store.New(pool)
	var googleClient gcal.Client
	var box *crypto.Box
	var pusher *calsync.Pusher
	var calendar handler.CalendarSync
	if cfg.GoogleClientID != "" {
		googleClient = gcal.NewHTTP(gcal.HTTPOptions{
			ClientID:     cfg.GoogleClientID,
			ClientSecret: cfg.GoogleClientSecret,
		})
		box, err = crypto.NewBox(cfg.TokenKey)
		if err != nil {
			log.Error("create crypto box", slog.String("error", err.Error()))
			googleClient = nil
		} else {
			pusher = calsync.NewPusher(calsync.Options{
				Store: st.Queries(), Google: googleClient, Box: box, Log: log, Now: time.Now,
			})
			calendar = pusher
		}
	}
	h := handler.New(handler.Options{
		Queries:      st.Queries(),
		Tx:           st,
		Bus:          busOrNil(bus),
		Family:       familyInternal,
		FamilyPublic: familyPub,
		Calendar:     calendar,
		Log:          log,
		Now:          time.Now,
	})

	workCtx, stopWork := context.WithCancel(ctx)
	var background sync.WaitGroup
	defer func() {
		stopWork()
		background.Wait()
	}()
	if bus != nil {
		consumer := members.NewWithStore(st.Queries(), st, log)
		stopMembers := events.SubscribeEventually(ctx, log, func(ctx context.Context) (func(), error) {
			return consumer.Subscribe(ctx, bus)
		})
		defer stopMembers()
	}

	background.Go(func() { runReminders(workCtx, st.Queries(), bus, cfg.ReminderTick, log) })

	if pusher != nil {
		puller := calsync.NewPuller(calsync.PullerOptions{
			Queries:      st.Queries(),
			Bus:          busOrNil(bus),
			Google:       googleClient,
			Box:          box,
			Tick:         cfg.SyncTick,
			RetryPending: pusher.RetryPending,
			Log:          log,
		})
		background.Go(func() { puller.Run(workCtx) })
	}

	publicSrv := newServer(cfg.HTTPPort, rpc.CORS(cfg.CORSAllowedOrigins, publicMux(h, verifier, health, log)))
	internalSrv := newServer(cfg.GRPCPort, internalMux(h, health, log))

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

func publicMux(h *handler.Handler, verifier *fmauth.Verifier, pool database.Pinger, log *slog.Logger) *http.ServeMux {
	mux := http.NewServeMux()
	path, svc := tasksv1connect.NewTasksServiceHandler(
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
	path, svc := tasksv1connect.NewTasksServiceHandler(h,
		connect.WithReadMaxBytes(maxRequestBytes),
		connect.WithInterceptors(rpc.Recover(log), rpc.Observe(log), rpc.RejectNUL()),
	)
	mux.Handle(path, svc)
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

func busOrNil(bus *events.Bus) handler.EventBus {
	if bus == nil {
		return nil
	}
	return bus
}

func runReminders(ctx context.Context, q db.Querier, bus *events.Bus, tick time.Duration, log *slog.Logger) {
	if bus == nil {
		log.Warn("reminder scheduler disabled: no event bus")
		return
	}
	schedule.NewReminders(schedule.NewReminderPoster(q, bus, time.Now, log), tick, log).Run(ctx)
}

func h1AndUnencryptedH2() *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	p.SetUnencryptedHTTP2(true)
	return p
}
