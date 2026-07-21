package events

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus/testutil"
)

func TestTelemetryObservedCountsResultsUnderTheSubscribedSubject(t *testing.T) {
	const subject = Subject("telemetry.test.counted")
	msg := &fakeMsg{subject: string(subject)}
	boom := errors.New("boom")

	for _, want := range []error{nil, boom} {
		h := observed(subject, msg, func(context.Context, Subject, []byte) error { return want })
		if got := h(context.Background(), subject, nil); !errors.Is(got, want) {
			t.Fatalf("err = %v, want %v", got, want)
		}
	}
	dispatch(context.Background(), observed(subject, msg, func(context.Context, Subject, []byte) error {
		panic("handler")
	}), msg)

	for result, want := range map[string]float64{"ok": 1, "error": 2} {
		if got := testutil.ToFloat64(handledTotal.WithLabelValues(string(subject), result)); got != want {
			t.Errorf("handled %s = %v, want %v", result, got, want)
		}
	}
}

func TestTelemetryExhaustedCountsOnlyTheFailedLastDelivery(t *testing.T) {
	const subject = Subject("telemetry.test.exhausted")
	boom := errors.New("boom")
	deliver := func(attempt uint64, result error) {
		msg := &fakeMsg{subject: string(subject), delivered: attempt}
		dispatch(context.Background(), observed(subject, msg, func(context.Context, Subject, []byte) error {
			return result
		}), msg)
	}

	deliver(maxDeliver-1, boom)
	deliver(maxDeliver, nil)
	if got := testutil.ToFloat64(exhaustedTotal.WithLabelValues(string(subject))); got != 0 {
		t.Fatalf("exhausted = %v before the last failure, want 0", got)
	}
	deliver(maxDeliver, boom)
	if got := testutil.ToFloat64(exhaustedTotal.WithLabelValues(string(subject))); got != 1 {
		t.Errorf("exhausted = %v, want 1", got)
	}
}

func TestTelemetryExhaustedSeriesExistsBeforeTheFirstDelivery(t *testing.T) {
	url := os.Getenv("NATS_TEST_URL")
	if url == "" {
		t.Skip("NATS_TEST_URL is not set")
	}
	bus, err := Connect(Config{URL: url, Name: "exhausted-series-test"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(bus.Close)
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	domain := fmt.Sprintf("series%d", time.Now().UnixNano())
	if err := bus.EnsureStream(ctx, domain); err != nil {
		t.Fatal(err)
	}
	before := testutil.CollectAndCount(exhaustedTotal)
	stop, err := bus.Subscribe(ctx, Subject(domain+".item.queued"), "series-test",
		func(context.Context, Subject, []byte) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	if got := testutil.CollectAndCount(exhaustedTotal); got != before+1 {
		t.Fatalf("exhausted series = %d, want %d", got, before+1)
	}
}
