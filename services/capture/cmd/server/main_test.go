package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/rpc"
	"github.com/nnc/family-manager/sdk/go/capture/v1/capturev1connect"
	"github.com/nnc/family-manager/services/capture/internal/handler"
)

const testKey = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="

type pinger struct{ err error }

func (p pinger) Ping(context.Context) error { return p.err }

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func testHandler() *handler.Handler { return handler.New(handler.Options{Log: quiet()}) }

type failedRetentionWorker struct{ err error }

func (w failedRetentionWorker) Run(context.Context) error { return w.err }

type cancelableRetentionWorker struct {
	started chan struct{}
	stopped chan struct{}
}

func (w cancelableRetentionWorker) Run(ctx context.Context) error {
	close(w.started)
	<-ctx.Done()
	close(w.stopped)
	return nil
}

func TestRetentionWorkerFailureReachesServerErrorChannel(t *testing.T) {
	want := errors.New("purge database unavailable")
	errC := make(chan error, 1)
	startRetentionWorker(context.Background(), failedRetentionWorker{err: want}, errC)

	select {
	case err := <-errC:
		if !errors.Is(err, want) || !strings.Contains(err.Error(), "capture retention worker") {
			t.Fatalf("error = %v, want wrapped purge failure", err)
		}
	case <-time.After(time.Second):
		t.Fatal("retention worker failure was not reported")
	}
}

func TestRetentionWorkerCancelWaitsForWorkerExit(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	worker := cancelableRetentionWorker{started: make(chan struct{}), stopped: make(chan struct{})}
	done := startRetentionWorker(ctx, worker, make(chan error, 1))
	<-worker.started
	cancel()

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("retention worker did not exit after cancellation")
	}
	select {
	case <-worker.stopped:
	default:
		t.Fatal("retention worker completion was signaled before it stopped")
	}
}

func TestRunMissingConfig(t *testing.T) {
	t.Setenv("CAPTURE_DATABASE_URL", "")
	if err := run(); err == nil {
		t.Fatal("expected error from missing config, got nil")
	}
}

func TestRunFailsWithoutSealKey(t *testing.T) {
	t.Setenv("CAPTURE_DATABASE_URL", "postgres://x")
	t.Setenv("CAPTURE_JWKS_URL", "http://auth/.well-known/jwks.json")
	t.Setenv("CAPTURE_SEAL_KEY", "")
	err := run()
	if err == nil || !strings.Contains(err.Error(), "CAPTURE_SEAL_KEY") {
		t.Fatalf("expected a seal key error, got %v", err)
	}
}

func TestRunFailsWithMalformedSealKey(t *testing.T) {
	t.Setenv("CAPTURE_DATABASE_URL", "postgres://x")
	t.Setenv("CAPTURE_JWKS_URL", "http://auth/.well-known/jwks.json")
	t.Setenv("CAPTURE_SEAL_KEY", "c2hvcnQ=")
	err := run()
	if err == nil || !strings.Contains(err.Error(), "CAPTURE_SEAL_KEY") {
		t.Fatalf("expected a seal key error, got %v", err)
	}
}

func verifier(t *testing.T) *fmauth.Verifier {
	t.Helper()
	v, err := fmauth.NewVerifier(fmauth.VerifierConfig{JWKSURL: "http://127.0.0.1:1/jwks.json"})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func get(t *testing.T, mux http.Handler, path string) int {
	t.Helper()
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec.Code
}

func TestHealthzOnBothListeners(t *testing.T) {
	ok := pinger{}
	down := pinger{err: errors.New("db down")}
	cases := []struct {
		name string
		mux  http.Handler
		want int
	}{
		{"public up", publicMux(testHandler(), verifier(t), ok, quiet()), http.StatusOK},
		{"public down", publicMux(testHandler(), verifier(t), down, quiet()), http.StatusServiceUnavailable},
		{"internal up", internalMux(ok, quiet()), http.StatusOK},
		{"internal down", internalMux(down, quiet()), http.StatusServiceUnavailable},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := get(t, c.mux, "/healthz"); got != c.want {
				t.Fatalf("status = %d, want %d", got, c.want)
			}
		})
	}
}

func TestMetricsOnlyOnInternal(t *testing.T) {
	if got := get(t, internalMux(pinger{}, quiet()), rpc.MetricsPath); got != http.StatusOK {
		t.Fatalf("internal metrics status = %d, want 200", got)
	}
	if got := get(t, publicMux(testHandler(), verifier(t), pinger{}, quiet()), rpc.MetricsPath); got != http.StatusNotFound {
		t.Fatalf("public metrics status = %d, want 404", got)
	}
}

func post(t *testing.T, mux http.Handler, procedure string) int {
	t.Helper()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, procedure, strings.NewReader("{}"))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(rec, req)
	return rec.Code
}

func TestEveryPublicProcedureRequiresAuth(t *testing.T) {
	mux := publicMux(testHandler(), verifier(t), pinger{}, quiet())
	procedures := []string{
		capturev1connect.CaptureServiceSubmitNotificationsProcedure,
		capturev1connect.CaptureServiceListSuggestionsProcedure,
		capturev1connect.CaptureServiceConfirmSuggestionProcedure,
		capturev1connect.CaptureServiceDismissSuggestionProcedure,
		capturev1connect.CaptureServiceListCapturedNotificationsProcedure,
		capturev1connect.CaptureServiceDeleteCapturedNotificationProcedure,
		capturev1connect.CaptureServiceGetCaptureSettingsProcedure,
		capturev1connect.CaptureServiceSetCaptureSettingsProcedure,
		capturev1connect.CaptureServiceListPrefillRulesProcedure,
		capturev1connect.CaptureServiceDeletePrefillRuleProcedure,
		capturev1connect.CaptureServiceClearPrefillRulesProcedure,
	}
	for _, procedure := range procedures {
		t.Run(procedure, func(t *testing.T) {
			if got := post(t, mux, procedure); got != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", got)
			}
		})
	}
}

func TestInternalDoesNotMountCaptureService(t *testing.T) {
	mux := internalMux(pinger{}, quiet())
	for _, procedure := range []string{
		capturev1connect.CaptureServiceSubmitNotificationsProcedure,
		capturev1connect.CaptureServiceListSuggestionsProcedure,
		capturev1connect.CaptureServiceConfirmSuggestionProcedure,
		capturev1connect.CaptureServiceDismissSuggestionProcedure,
		capturev1connect.CaptureServiceListCapturedNotificationsProcedure,
		capturev1connect.CaptureServiceDeleteCapturedNotificationProcedure,
		capturev1connect.CaptureServiceGetCaptureSettingsProcedure,
		capturev1connect.CaptureServiceSetCaptureSettingsProcedure,
		capturev1connect.CaptureServiceListPrefillRulesProcedure,
		capturev1connect.CaptureServiceDeletePrefillRuleProcedure,
		capturev1connect.CaptureServiceClearPrefillRulesProcedure,
	} {
		if got := post(t, mux, procedure); got != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404", procedure, got)
		}
	}
}
