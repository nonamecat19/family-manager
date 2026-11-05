package rpc

import (
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

type Worker string

const (
	WorkerFamilyOutbox         Worker = "family_outbox"
	WorkerFinanceOutbox        Worker = "finance_outbox"
	WorkerRecipesOutbox        Worker = "recipes_outbox"
	WorkerTasksReminders       Worker = "tasks_reminders"
	WorkerTasksCalendarSync    Worker = "tasks_calendar_sync"
	WorkerNotificationReceipts Worker = "notifications_receipts"
	WorkerTelegramTasks        Worker = "telegram_tasks"
)

var (
	workerBatchDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "worker_batch_duration_seconds",
		Help:    "Time spent processing one background worker batch.",
		Buckets: []float64{.005, .025, .1, .25, .5, 1, 2.5, 5, 10, 30, 60, 300},
	}, []string{"worker"})

	workerItemsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "worker_items_total",
		Help: "Items a background worker finished, by result.",
	}, []string{"worker", "result"})

	workerErrorsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "worker_batch_errors_total",
		Help: "Background worker batches that could not be read or completed.",
	}, []string{"worker"})

	workerOldestPending = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Name: "worker_oldest_pending_age_seconds",
		Help: "Age of the oldest item in the most recently read batch, zero when nothing was claimable.",
	}, []string{"worker"})
)

func ObserveBatch(worker Worker, started time.Time, succeeded, failed int, err error) {
	name := string(worker)
	workerBatchDuration.WithLabelValues(name).Observe(time.Since(started).Seconds())
	workerItemsTotal.WithLabelValues(name, "ok").Add(float64(succeeded))
	workerItemsTotal.WithLabelValues(name, "error").Add(float64(failed))
	if err != nil {
		workerErrorsTotal.WithLabelValues(name).Inc()
	}
}

func ObserveDropped(worker Worker) {
	workerItemsTotal.WithLabelValues(string(worker), "dropped").Inc()
}

func ObserveOldestPending(worker Worker, age time.Duration) {
	workerOldestPending.WithLabelValues(string(worker)).Set(max(age, 0).Seconds())
}
