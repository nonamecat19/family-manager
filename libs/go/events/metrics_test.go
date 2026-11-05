package events

import (
	"context"
	"errors"
	"testing"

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
