package database

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
)

func TestTelemetryQueryTracerObservesByResultOnly(t *testing.T) {
	tracer := queryTracer{}
	for _, err := range []error{nil, errors.New("boom")} {
		ctx := tracer.TraceQueryStart(context.Background(), nil, pgx.TraceQueryStartData{SQL: "SELECT secret"})
		tracer.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: err})
	}
	tracer.TraceQueryEnd(context.Background(), nil, pgx.TraceQueryEndData{})

	if got := testutil.CollectAndCount(queryDuration); got != 2 {
		t.Fatalf("series = %d, want 2", got)
	}
}

func TestTelemetryPoolCollectorReportsStats(t *testing.T) {
	cfg, err := pgxpool.ParseConfig("postgres://user@127.0.0.1:1/db?pool_max_conns=7")
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(pool.Close)

	collector := &poolCollector{}
	if got := testutil.CollectAndCount(collector); got != 0 {
		t.Fatalf("metrics without a pool = %d, want 0", got)
	}
	collector.pool.Store(pool)

	registry := prometheus.NewRegistry()
	registry.MustRegister(collector)
	want := `
# HELP db_pool_max_connections Configured pool size limit.
# TYPE db_pool_max_connections gauge
db_pool_max_connections 7
`
	if err := testutil.GatherAndCompare(registry, strings.NewReader(want), "db_pool_max_connections"); err != nil {
		t.Fatal(err)
	}
	if got := testutil.CollectAndCount(collector, "db_pool_connections"); got != 3 {
		t.Fatalf("connection states = %d, want 3", got)
	}
}
