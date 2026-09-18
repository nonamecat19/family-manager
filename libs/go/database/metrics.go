package database

import (
	"context"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var queryDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
	Name:    "db_query_duration_seconds",
	Help:    "Time spent on a database query, by result.",
	Buckets: []float64{.001, .0025, .005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5},
}, []string{"result"})

type queryTracer struct{}

type queryStartKey struct{}

func (queryTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	ctx = startQuerySpan(ctx, data.SQL)
	return context.WithValue(ctx, queryStartKey{}, time.Now())
}

func (queryTracer) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryEndData) {
	endQuerySpan(ctx, data.Err)
	started, ok := ctx.Value(queryStartKey{}).(time.Time)
	if !ok {
		return
	}
	result := "ok"
	if data.Err != nil {
		result = "error"
	}
	queryDuration.WithLabelValues(result).Observe(time.Since(started).Seconds())
}

var (
	poolConnections = prometheus.NewDesc("db_pool_connections",
		"Connections in the pool, by state.", []string{"state"}, nil)
	poolMaxConnections = prometheus.NewDesc("db_pool_max_connections",
		"Configured pool size limit.", nil, nil)
	poolAcquires = prometheus.NewDesc("db_pool_acquires_total",
		"Successful connection acquisitions.", nil, nil)
	poolAcquireSeconds = prometheus.NewDesc("db_pool_acquire_duration_seconds_total",
		"Total time spent acquiring connections.", nil, nil)
	poolEmptyAcquires = prometheus.NewDesc("db_pool_empty_acquires_total",
		"Acquisitions that had to wait because the pool was empty.", nil, nil)
	poolEmptyWaitSeconds = prometheus.NewDesc("db_pool_empty_acquire_wait_seconds_total",
		"Total time spent waiting on an empty pool.", nil, nil)
	poolCanceledAcquires = prometheus.NewDesc("db_pool_canceled_acquires_total",
		"Acquisitions abandoned because their context ended.", nil, nil)
)

type poolCollector struct {
	pool atomic.Pointer[pgxpool.Pool]
}

var pools = &poolCollector{}

func init() {
	prometheus.MustRegister(pools)
}

func (c *poolCollector) Describe(ch chan<- *prometheus.Desc) {
	for _, d := range []*prometheus.Desc{
		poolConnections, poolMaxConnections, poolAcquires, poolAcquireSeconds,
		poolEmptyAcquires, poolEmptyWaitSeconds, poolCanceledAcquires,
	} {
		ch <- d
	}
}

func (c *poolCollector) Collect(ch chan<- prometheus.Metric) {
	pool := c.pool.Load()
	if pool == nil {
		return
	}
	s := pool.Stat()
	gauge := func(d *prometheus.Desc, v float64, labels ...string) {
		ch <- prometheus.MustNewConstMetric(d, prometheus.GaugeValue, v, labels...)
	}
	counter := func(d *prometheus.Desc, v float64) {
		ch <- prometheus.MustNewConstMetric(d, prometheus.CounterValue, v)
	}
	gauge(poolConnections, float64(s.AcquiredConns()), "acquired")
	gauge(poolConnections, float64(s.IdleConns()), "idle")
	gauge(poolConnections, float64(s.TotalConns()), "total")
	gauge(poolMaxConnections, float64(s.MaxConns()))
	counter(poolAcquires, float64(s.AcquireCount()))
	counter(poolAcquireSeconds, s.AcquireDuration().Seconds())
	counter(poolEmptyAcquires, float64(s.EmptyAcquireCount()))
	counter(poolEmptyWaitSeconds, s.EmptyAcquireWaitTime().Seconds())
	counter(poolCanceledAcquires, float64(s.CanceledAcquireCount()))
}
