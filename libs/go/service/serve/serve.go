package serve

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
)

const (
	ReadHeaderTimeout      = 10 * time.Second
	IdleTimeout            = 120 * time.Second
	DefaultShutdownTimeout = 10 * time.Second
	HealthcheckUsage       = "probe this container's own /healthz over loopback and exit"
)

type ServerOption func(*http.Server)

func WithMaxHeaderBytes(n int) ServerOption {
	return func(s *http.Server) { s.MaxHeaderBytes = n }
}

func NewServer(port string, root http.Handler, opts ...ServerOption) *http.Server {
	srv := &http.Server{
		Addr:              fmt.Sprintf(":%s", port),
		Handler:           root,
		Protocols:         H1AndUnencryptedH2(),
		ReadHeaderTimeout: ReadHeaderTimeout,
		IdleTimeout:       IdleTimeout,
	}
	for _, opt := range opts {
		opt(srv)
	}
	return srv
}

func H1AndUnencryptedH2() *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	p.SetUnencryptedHTTP2(true)
	return p
}

type Listener struct {
	Name   string
	Server *http.Server
}

type Options struct {
	Listeners       []Listener
	Log             *slog.Logger
	Errors          <-chan error
	OnListenerError func()
	Drain           func()
	ShutdownTimeout time.Duration
	AfterShutdown   []func(ctx context.Context)
}

func Run(ctx context.Context, o Options) error {
	log := o.Log
	if log == nil {
		log = slog.Default()
	}
	timeout := o.ShutdownTimeout
	if timeout <= 0 {
		timeout = DefaultShutdownTimeout
	}

	errc := make(chan error, len(o.Listeners))
	for _, l := range o.Listeners {
		srv, name := l.Server, l.Name
		log.Info("listening", slog.String("listener", name), slog.String("addr", srv.Addr))
		go func() {
			if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				errc <- fmt.Errorf("%s listener: %w", name, err)
			}
		}()
	}

	var err error
	select {
	case err = <-errc:
	case err = <-o.Errors:
	case <-ctx.Done():
		log.Info("shutting down")
		if o.Drain != nil {
			o.Drain()
		}
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
		defer cancel()
		for _, l := range o.Listeners {
			if err := l.Server.Shutdown(shutdownCtx); err != nil {
				return err
			}
		}
		for _, after := range o.AfterShutdown {
			after(shutdownCtx)
		}
		return nil
	}
	if o.OnListenerError != nil {
		o.OnListenerError()
	}
	return err
}

func HealthcheckFlag(fs *flag.FlagSet) *bool {
	return fs.Bool("healthcheck", false, HealthcheckUsage)
}

func Healthcheck(stderr io.Writer, port func() (string, error)) int {
	if err := probe(port); err != nil {
		_, _ = fmt.Fprintln(stderr, "healthcheck:", err)
		return 1
	}
	return 0
}

func probe(port func() (string, error)) error {
	p, err := port()
	if err != nil {
		return err
	}
	return rpc.Probe(p, 0)
}

type BusConfig struct {
	URL         string
	Name        string
	Stream      string
	Required    bool
	OptionalURL bool
}

type Bus interface {
	EnsureStream(ctx context.Context, domain string) error
	EnsureStreamEventually(ctx context.Context, domain string, log *slog.Logger)
}

func ConnectBus(ctx context.Context, cfg BusConfig, log *slog.Logger) (*events.Bus, error) {
	if log == nil {
		log = slog.Default()
	}
	if cfg.OptionalURL && cfg.URL == "" {
		log.Warn("events disabled: no NATS url")
		return nil, nil
	}
	bus, err := events.Connect(events.Config{URL: cfg.URL, Name: cfg.Name, RetryOnFailedConnect: true})
	if err != nil {
		if cfg.Required {
			return nil, err
		}
		log.Warn("events disabled", slog.String("error", err.Error()))
		return nil, nil
	}
	EnsureStream(ctx, bus, cfg.Stream, log)
	return bus, nil
}

func EnsureStream(ctx context.Context, bus Bus, stream string, log *slog.Logger) {
	if stream == "" {
		return
	}
	if err := bus.EnsureStream(ctx, stream); err != nil {
		log.Warn("ensure stream failed, retrying in background", slog.String("error", err.Error()))
		go bus.EnsureStreamEventually(ctx, stream, log)
	}
}
