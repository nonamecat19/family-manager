package events

import (
	"context"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	handleDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "events_handle_duration_seconds",
		Help:    "Time spent handling a delivered event, by subscribed subject.",
		Buckets: []float64{.005, .025, .1, .25, .5, 1, 2.5, 5, 10, 30, 60},
	}, []string{"subject"})

	handledTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "events_handled_total",
		Help: "Event deliveries handled, by subscribed subject and result.",
	}, []string{"subject", "result"})

	redeliveredTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "events_redelivered_total",
		Help: "Event deliveries beyond the first attempt, by subscribed subject.",
	}, []string{"subject"})

	exhaustedTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "events_deliveries_exhausted_total",
		Help: "Events whose last allowed delivery failed and will not be redelivered, by subscribed subject.",
	}, []string{"subject"})

	deliveryAge = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "events_delivery_age_seconds",
		Help: "Age in the stream of the most recently delivered event, by subscribed subject.",
	}, []string{"subject"})
)

func observed(subscribed Subject, m ackable, h Handler) Handler {
	name := string(subscribed)
	exhaustedTotal.WithLabelValues(name)
	return func(ctx context.Context, subject Subject, payload []byte) error {
		last := false
		if meta, err := m.Metadata(); err == nil && meta != nil {
			last = meta.NumDelivered >= maxDeliver
			if meta.NumDelivered > 1 {
				redeliveredTotal.WithLabelValues(name).Inc()
			}
			if !meta.Timestamp.IsZero() {
				deliveryAge.WithLabelValues(name).Set(max(time.Since(meta.Timestamp), 0).Seconds())
			}
		}
		started := time.Now()
		result := "error"
		defer func() {
			handleDuration.WithLabelValues(name).Observe(time.Since(started).Seconds())
			handledTotal.WithLabelValues(name, result).Inc()
			if last && result != "ok" {
				exhaustedTotal.WithLabelValues(name).Inc()
			}
		}()
		err := h(ctx, subject, payload)
		if err == nil {
			result = "ok"
		}
		return err
	}
}
