package database

import (
	"net/http"
	"sync/atomic"
)

type Health struct {
	Pinger
	draining atomic.Bool
}

func NewHealth(p Pinger) *Health { return &Health{Pinger: p} }

func (h *Health) Drain() { h.draining.Store(true) }

func (h *Health) Draining() bool { return h.draining.Load() }

type drainer interface{ Draining() bool }

func RegisterProbes(mux *http.ServeMux, p Pinger) {
	mux.HandleFunc("GET /healthz", HealthHandler(p, 0))
	mux.HandleFunc("GET /livez", livenessHandler)
	mux.HandleFunc("GET /readyz", readinessHandler(p))
}

func livenessHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte("ok"))
}

func readinessHandler(p Pinger) http.HandlerFunc {
	check := HealthHandler(p, 0)
	return func(w http.ResponseWriter, r *http.Request) {
		if d, ok := p.(drainer); ok && d.Draining() {
			http.Error(w, "shutting down", http.StatusServiceUnavailable)
			return
		}
		check(w, r)
	}
}
