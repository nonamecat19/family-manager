package rpc

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	"google.golang.org/protobuf/types/known/emptypb"
)

func TestTelemetryObserveClientCountsOutboundCalls(t *testing.T) {
	const procedure = "/telemetry.test.v1.Svc/Outbound"
	mux := http.NewServeMux()
	mux.Handle(procedure, connect.NewUnaryHandler(procedure,
		func(context.Context, *connect.Request[emptypb.Empty]) (*connect.Response[emptypb.Empty], error) {
			return nil, connect.NewError(connect.CodeUnavailable, errors.New("down"))
		}))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	client := connect.NewClient[emptypb.Empty, emptypb.Empty](
		srv.Client(), srv.URL+procedure, connect.WithInterceptors(ObserveClient()))

	before := testutil.ToFloat64(clientRequestsTotal.WithLabelValues(procedure, "unavailable"))
	_, err := client.CallUnary(context.Background(), connect.NewRequest(&emptypb.Empty{}))
	if connect.CodeOf(err) != connect.CodeUnavailable {
		t.Fatalf("err = %v, want unavailable", err)
	}
	if got := testutil.ToFloat64(clientRequestsTotal.WithLabelValues(procedure, "unavailable")) - before; got != 1 {
		t.Errorf("count delta = %v, want 1", got)
	}
}

func TestTelemetryWorkerMetrics(t *testing.T) {
	const worker = Worker("telemetry_test")
	ObserveBatch(worker, time.Now(), 3, 2, errors.New("read failed"))
	ObserveOldestPending(worker, 90*time.Second)

	for result, want := range map[string]float64{"ok": 3, "error": 2} {
		if got := testutil.ToFloat64(workerItemsTotal.WithLabelValues(string(worker), result)); got != want {
			t.Errorf("items %s = %v, want %v", result, got, want)
		}
	}
	if got := testutil.ToFloat64(workerErrorsTotal.WithLabelValues(string(worker))); got != 1 {
		t.Errorf("batch errors = %v, want 1", got)
	}
	if got := testutil.ToFloat64(workerOldestPending.WithLabelValues(string(worker))); got != 90 {
		t.Errorf("oldest pending = %v, want 90", got)
	}
	ObserveOldestPending(worker, -time.Second)
	if got := testutil.ToFloat64(workerOldestPending.WithLabelValues(string(worker))); got != 0 {
		t.Errorf("negative age = %v, want 0", got)
	}
}

func TestTelemetryLabelsAreBounded(t *testing.T) {
	ObserveBatch(Worker("telemetry_labels"), time.Now(), 1, 0, nil)
	families, err := prometheus.DefaultGatherer.Gather()
	if err != nil {
		t.Fatalf("gather: %v", err)
	}
	allowed := []string{"procedure", "code", "worker", "result"}
	for _, family := range families {
		name := family.GetName()
		if !strings.HasPrefix(name, "rpc_") && !strings.HasPrefix(name, "worker_") {
			continue
		}
		for _, metric := range family.GetMetric() {
			for _, label := range metric.GetLabel() {
				if !slices.Contains(allowed, label.GetName()) {
					t.Errorf("%s has label %q outside the bounded set", name, label.GetName())
				}
			}
		}
	}
}

func TestTelemetrySampleBacklogKeepsLastValueOnError(t *testing.T) {
	const worker = Worker("telemetry_backlog")
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	SampleBacklog(ctx, worker, time.Millisecond, func(context.Context) (float64, error) {
		calls++
		if calls == 1 {
			return 420, nil
		}
		cancel()
		return 0, errors.New("database down")
	})
	if got := testutil.ToFloat64(workerOldestUnpublished.WithLabelValues(string(worker))); got != 420 {
		t.Errorf("oldest unpublished = %v, want 420", got)
	}
}
