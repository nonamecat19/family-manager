package events

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/nats-io/nats.go/jetstream"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

func TestBacklogConsumerBoundsAreExplicit(t *testing.T) {
	cfg := consumerConfig(SubjectTasksTaskDue, "durable")
	if cfg.MaxAckPending != consumerAckPending || cfg.MaxDeliver != maxDeliver || cfg.AckPolicy != jetstream.AckExplicitPolicy {
		t.Fatalf("consumer bounds drifted: %+v", cfg)
	}
	if got := bufferFor(SubscribeOptions{Heartbeat: time.Second}); got != 1 {
		t.Fatalf("a message waiting behind a slow handler is not heartbeated, buffer = %d", got)
	}
	if got := bufferFor(SubscribeOptions{}); got != consumerBuffer || got > 16 {
		t.Fatalf("buffer = %d", got)
	}
}

type fakeConsume struct {
	closed  chan struct{}
	stopped bool
	closeOn bool
}

func (f *fakeConsume) Closed() <-chan struct{} { return f.closed }

func (f *fakeConsume) Stop() {
	f.stopped = true
	if f.closeOn {
		close(f.closed)
	}
}

func TestBacklogStopWaitsForTheConsumerButNotForever(t *testing.T) {
	clean := &fakeConsume{closed: make(chan struct{}), closeOn: true}
	stopConsumer(clean, time.Minute)
	stuck := &fakeConsume{closed: make(chan struct{})}
	started := time.Now()
	stopConsumer(stuck, 20*time.Millisecond)
	if !clean.stopped || !stuck.stopped || time.Since(started) > time.Second {
		t.Fatalf("stop did not abandon within its bound: %s", time.Since(started))
	}
}

func TestBacklogBrokerDrainsTenThousandWithRedeliveryAndRestart(t *testing.T) {
	url := os.Getenv("NATS_TEST_URL")
	if url == "" {
		t.Skip("NATS_TEST_URL is not set")
	}
	const total = 10000
	bus, err := Connect(Config{URL: url, Name: "backlog-test"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(bus.Close)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	domain := fmt.Sprintf("backlog%d", time.Now().UnixNano())
	subject := Subject(domain + ".item.queued")
	if err := bus.EnsureStream(ctx, domain); err != nil {
		t.Fatal(err)
	}
	for i := range total {
		if err := bus.Publish(ctx, subject, wrapperspb.Int32(int32(i))); err != nil {
			t.Fatal(err)
		}
	}

	var mu sync.Mutex
	seen := map[string]int{}
	handled := map[string]bool{}
	failures, redeliveries, inFlight, peak := 0, 0, 0, 0
	half, done := make(chan struct{}), make(chan struct{})
	var halfOnce, doneOnce sync.Once
	handler := func(_ context.Context, _ Subject, payload []byte) error {
		mu.Lock()
		defer mu.Unlock()
		inFlight++
		peak = max(peak, inFlight)
		defer func() { inFlight-- }()
		key := string(payload)
		seen[key]++
		if seen[key] > 1 {
			redeliveries++
		}
		if len(seen)%2000 == 0 && seen[key] == 1 {
			failures++
			return errors.New("slow dependency failed")
		}
		handled[key] = true
		if len(handled) >= total/2 {
			halfOnce.Do(func() { close(half) })
		}
		if len(handled) == total {
			doneOnce.Do(func() { close(done) })
		}
		return nil
	}

	started := time.Now()
	stop, err := bus.Subscribe(ctx, subject, "backlog-durable", handler)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-half:
	case <-ctx.Done():
		t.Fatal("first half did not drain")
	}
	stop()
	mu.Lock()
	atStop := len(handled)
	if inFlight != 0 {
		t.Errorf("stop returned with %d handlers running", inFlight)
	}
	mu.Unlock()
	time.Sleep(100 * time.Millisecond)
	mu.Lock()
	if len(handled) != atStop {
		t.Errorf("handlers ran after stop: %d -> %d", atStop, len(handled))
	}
	mu.Unlock()

	stop, err = bus.Subscribe(ctx, subject, "backlog-durable", handler)
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	select {
	case <-done:
	case <-ctx.Done():
		mu.Lock()
		defer mu.Unlock()
		t.Fatalf("backlog did not drain: %d of %d", len(handled), total)
	}
	mu.Lock()
	defer mu.Unlock()
	if peak != 1 {
		t.Errorf("peak concurrency per consumer = %d, want 1", peak)
	}
	t.Logf("perf: events backlog=%d seconds=%.3f errors=%d redeliveries=%d",
		total, time.Since(started).Seconds(), failures, redeliveries)
}
