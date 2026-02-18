package logger

import (
	"context"
	"log/slog"
	"os"
	"sync/atomic"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
)

const (
	exportTimeout = 5 * time.Second
	flushTimeout  = 3 * time.Second
	errorLogEvery = time.Minute
)

func SetupTracing(ctx context.Context, service string, log *slog.Logger) (flush func()) {
	if log == nil {
		log = slog.Default()
	}
	otel.SetTextMapPropagator(propagation.TraceContext{})
	otel.SetErrorHandler(&throttledErrors{log: log})

	opts := []sdktrace.TracerProviderOption{
		sdktrace.WithSampler(sdktrace.AlwaysSample()),
		sdktrace.WithResource(resource.NewSchemaless(attribute.String("service.name", service))),
	}
	if exportConfigured() {
		exporter, err := otlptracehttp.New(ctx, otlptracehttp.WithTimeout(exportTimeout))
		if err != nil {
			log.Warn("trace export disabled", slog.String("error", err.Error()))
		} else {
			opts = append(opts, sdktrace.WithBatcher(exporter))
		}
	}
	provider := sdktrace.NewTracerProvider(opts...)
	otel.SetTracerProvider(provider)

	return func() {
		flushCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), flushTimeout)
		defer cancel()
		if err := provider.Shutdown(flushCtx); err != nil {
			log.Warn("trace flush incomplete", slog.String("error", err.Error()))
		}
	}
}

func exportConfigured() bool {
	return os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") != "" || os.Getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT") != ""
}

type throttledErrors struct {
	log  *slog.Logger
	next atomic.Int64
}

func (h *throttledErrors) Handle(err error) {
	now := time.Now().UnixNano()
	next := h.next.Load()
	if now < next || !h.next.CompareAndSwap(next, now+int64(errorLogEvery)) {
		return
	}
	h.log.Warn("telemetry error", slog.String("error", err.Error()))
}
