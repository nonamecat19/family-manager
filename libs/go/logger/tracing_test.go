package logger

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

func noEndpoint(t *testing.T) {
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "")
	t.Setenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "")
}

func TestTracingWithoutEndpointStillCorrelatesAndPropagates(t *testing.T) {
	noEndpoint(t)
	var out bytes.Buffer
	log := slog.New(ContextHandler(slog.NewJSONHandler(&out, nil)))
	flush := SetupTracing(context.Background(), "test", log)
	defer flush()

	ctx, span := otel.Tracer("test").Start(context.Background(), "op")
	log.InfoContext(ctx, "inside")
	carrier := propagation.MapCarrier{}
	otel.GetTextMapPropagator().Inject(ctx, carrier)
	span.End()

	var record map[string]any
	if err := json.Unmarshal(out.Bytes(), &record); err != nil {
		t.Fatalf("log record: %v", err)
	}
	traceID := span.SpanContext().TraceID().String()
	if record["trace_id"] != traceID || record["span_id"] != span.SpanContext().SpanID().String() {
		t.Errorf("record = %v, want the span's ids", record)
	}
	if !strings.Contains(carrier.Get("traceparent"), traceID) {
		t.Errorf("traceparent = %q, want it to carry %s", carrier.Get("traceparent"), traceID)
	}
}

func TestTracingFlushExportsToTheEndpoint(t *testing.T) {
	var requests atomic.Int32
	collector := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/traces" {
			requests.Add(1)
		}
	}))
	defer collector.Close()
	noEndpoint(t)
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", collector.URL)

	flush := SetupTracing(context.Background(), "test", nil)
	_, span := otel.Tracer("test").Start(context.Background(), "op")
	span.End()
	flush()

	if requests.Load() == 0 {
		t.Fatal("flush exported nothing")
	}
}

func TestTracingStalledCollectorNeverBlocksWork(t *testing.T) {
	release := make(chan struct{})
	collector := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	defer collector.Close()
	defer close(release)
	noEndpoint(t)
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", collector.URL)

	started := time.Now()
	flush := SetupTracing(context.Background(), "test", nil)
	for range 5000 {
		_, span := otel.Tracer("test").Start(context.Background(), "op")
		span.End()
	}
	if elapsed := time.Since(started); elapsed > 2*time.Second {
		t.Errorf("recording spans took %s with a stalled collector", elapsed)
	}
	started = time.Now()
	flush()
	if elapsed := time.Since(started); elapsed > flushTimeout+time.Second {
		t.Errorf("flush took %s, want at most %s", elapsed, flushTimeout)
	}
}
