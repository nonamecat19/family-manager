package database

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProbesSeparateLivenessFromReadiness(t *testing.T) {
	var down error
	health := NewHealth(pingFunc(func(context.Context) error { return down }))
	mux := http.NewServeMux()
	RegisterProbes(mux, health)

	check := func(stage string, want map[string]int) {
		t.Helper()
		for path, code := range want {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
			if rec.Code != code {
				t.Errorf("%s: %s = %d, want %d", stage, path, rec.Code, code)
			}
		}
	}

	check("healthy", map[string]int{"/livez": 200, "/readyz": 200, "/healthz": 200})
	down = errors.New("down")
	check("database down", map[string]int{"/livez": 200, "/readyz": 503, "/healthz": 503})
	down = nil
	health.Drain()
	check("draining", map[string]int{"/livez": 200, "/readyz": 503, "/healthz": 200})
}
