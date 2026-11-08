package projection

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/events"
)

type lateBus struct {
	failures   int
	subscribed chan events.Subject
}

func (b *lateBus) Subscribe(_ context.Context, subject events.Subject, _ string, _ events.Handler) (func(), error) {
	if b.failures > 0 {
		b.failures--
		return nil, errors.New("stream not found")
	}
	b.subscribed <- subject
	return func() {}, nil
}

func TestRunSubscribesOnceTheStreamAppears(t *testing.T) {
	bus := &lateBus{failures: 3, subscribed: make(chan events.Subject, 2)}
	members := NewMembers(nil, nil)
	members.retryWait = time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		members.Run(ctx, bus)
	}()

	for range 2 {
		select {
		case <-bus.subscribed:
		case <-time.After(5 * time.Second):
			t.Fatal("projection never subscribed")
		}
	}
	cancel()
	<-done
}
