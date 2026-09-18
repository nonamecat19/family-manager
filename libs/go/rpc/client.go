package rpc

import (
	"context"
	"time"

	"connectrpc.com/connect"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	clientRequestsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "rpc_client_requests_total",
		Help: "Outbound Connect requests, by procedure and result code.",
	}, []string{"procedure", "code"})

	clientRequestDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "rpc_client_request_duration_seconds",
		Help:    "Time spent on an outbound Connect request, by procedure.",
		Buckets: []float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10},
	}, []string{"procedure"})
)

func ObserveClient() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if !req.Spec().IsClient {
				return next(ctx, req)
			}
			procedure := req.Spec().Procedure
			ctx, span := startClientSpan(ctx, procedure, req.Header())
			code := "internal"
			defer func() { endSpan(span, code) }()

			started := time.Now()
			resp, err := next(ctx, req)
			code = codeOf(err)
			clientRequestsTotal.WithLabelValues(procedure, code).Inc()
			clientRequestDuration.WithLabelValues(procedure).Observe(time.Since(started).Seconds())
			return resp, err
		}
	}
}
