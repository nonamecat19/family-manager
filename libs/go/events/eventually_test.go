package events

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestSubscribeEventuallyRetriesAndStopsOnce(t *testing.T) {
	var attempts, stopped atomic.Int32
	subscribed := make(chan struct{})
	stop := SubscribeEventually(context.Background(), nil, func(context.Context) (func(), error) {
		if attempts.Add(1) == 1 {
			return nil, errors.New("nats is down")
		}
		close(subscribed)
		return func() { stopped.Add(1) }, nil
	})

	select {
	case <-subscribed:
	case <-time.After(5 * time.Second):
		t.Fatal("never retried")
	}
	stop()
	stop()
	if stopped.Load() != 1 {
		t.Errorf("unsubscribed %d times, want 1", stopped.Load())
	}
}

func TestSubscribeEventuallyStopsWhileStillRetrying(t *testing.T) {
	stop := SubscribeEventually(context.Background(), nil, func(context.Context) (func(), error) {
		return nil, errors.New("nats is down")
	})
	done := make(chan struct{})
	go func() {
		stop()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("stop blocked while retrying")
	}
}

func TestHandlerContextOutlivesTheShutdownSignal(t *testing.T) {
	ctx, signal := context.WithCancel(context.Background())
	handlers, stop := handlerContext(ctx)
	signal()
	if handlers.Err() != nil {
		t.Fatal("an in-flight handler was cancelled by the shutdown signal")
	}
	stop()
	if handlers.Err() == nil {
		t.Fatal("stopping the consumer must cancel what is still running")
	}
}
