package outbox

import (
	"bufio"
	"context"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
)

func pinMetric(t *testing.T, series string) float64 {
	t.Helper()
	rec := httptest.NewRecorder()
	rpc.MetricsHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	scanner := bufio.NewScanner(strings.NewReader(rec.Body.String()))
	scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
	for scanner.Scan() {
		name, value, ok := strings.Cut(scanner.Text(), " ")
		if ok && name == series {
			v, err := strconv.ParseFloat(value, 64)
			if err != nil {
				t.Fatal(err)
			}
			return v
		}
	}
	return 0
}

type pinMetrics struct {
	ok, failed, errors, batches float64
}

func pinSnapshot(t *testing.T) pinMetrics {
	t.Helper()
	return pinMetrics{
		ok:      pinMetric(t, `worker_items_total{result="ok",worker="notes_outbox"}`),
		failed:  pinMetric(t, `worker_items_total{result="error",worker="notes_outbox"}`),
		errors:  pinMetric(t, `worker_batch_errors_total{worker="notes_outbox"}`),
		batches: pinMetric(t, `worker_batch_duration_seconds_count{worker="notes_outbox"}`),
	}
}

func (m pinMetrics) since(before pinMetrics) pinMetrics {
	return pinMetrics{
		ok: m.ok - before.ok, failed: m.failed - before.failed,
		errors: m.errors - before.errors, batches: m.batches - before.batches,
	}
}

func TestPinOutboxConstants(t *testing.T) {
	if Worker != "notes_outbox" || Domain != "notes" || SubjectNoteShared != "notes.note.shared" ||
		SubjectCommentAdded != "notes.comment.added" {
		t.Fatalf("worker %q domain %q subjects %q %q", Worker, Domain, SubjectNoteShared, SubjectCommentAdded)
	}
}

func TestPinDecodeErrorText(t *testing.T) {
	_, err := Decode("notes.note.created", nil)
	if err == nil || err.Error() != `notes outbox: unsupported subject "notes.note.created"` {
		t.Fatalf("unsupported subject = %v", err)
	}
	_, err = Decode(SubjectNoteShared, []byte{0xff})
	want := "notes outbox: decode notes.note.shared: "
	if err == nil || !strings.HasPrefix(err.Error(), want) || strings.Contains(err.Error(), "corrupt") {
		t.Fatalf("corrupt payload = %v, want the proto error after %q", err, want)
	}
}

func TestPinRetryDelayLadder(t *testing.T) {
	want := []int64{1, 2, 4, 8, 16, 32, 64, 128, 256, 300, 300, 300}
	for attempts, seconds := range want {
		if got := RetryDelay(int32(attempts)); got != time.Duration(seconds)*time.Second {
			t.Errorf("RetryDelay(%d) = %v, want %ds", attempts, got, seconds)
		}
	}
	for _, attempts := range []int32{-1, -100, 1 << 30} {
		got := RetryDelay(attempts)
		if (attempts < 0 && got != time.Second) || (attempts > 0 && got != 300*time.Second) {
			t.Errorf("RetryDelay(%d) = %v", attempts, got)
		}
	}
}

func TestPinUnreachableBrokerError(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 1)
	if err := NewRelay(pool, nil, nil).PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)
	if stored[0].lastError == nil || *stored[0].lastError != "notes outbox: event bus unavailable" || stored[0].attempts != 1 {
		t.Fatalf("row = %+v", stored[0])
	}
}

func TestPinUnsupportedRowLastError(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `INSERT INTO note_event_outbox (id, subject, payload)
		VALUES (gen_random_uuid(), 'notes.note.shared', '\xff')`); err != nil {
		t.Fatal(err)
	}
	for range 7 {
		if err := NewRelay(pool, &fakeBus{}, nil).PublishPending(ctx); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, "UPDATE note_event_outbox SET available_at = now()"); err != nil {
			t.Fatal(err)
		}
	}
	stored := rows(t, pool)
	if len(stored) != 1 || stored[0].published || stored[0].attempts != 7 || stored[0].lastError == nil ||
		!strings.HasPrefix(*stored[0].lastError, "notes outbox: decode notes.note.shared: ") ||
		strings.Contains(*stored[0].lastError, "corrupt") || strings.Contains(*stored[0].lastError, "dead") {
		t.Fatalf("a corrupt row = %+v, want it retried with the decode error and never dead-lettered", stored)
	}
}

func TestPinMetricsForAPublishedAndAFailedRow(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 3)
	before := pinSnapshot(t)
	if err := NewRelay(pool, &fakeBus{failOn: 2}, nil).PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := pinSnapshot(t).since(before); got != (pinMetrics{ok: 1, failed: 1, batches: 1}) {
		t.Fatalf("metrics moved by %+v", got)
	}
}

func TestPinNoMetricsWhenNothingIsPending(t *testing.T) {
	pool := testPool(t)
	before := pinSnapshot(t)
	if err := NewRelay(pool, &fakeBus{}, nil).PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := pinSnapshot(t).since(before); got != (pinMetrics{}) {
		t.Fatalf("metrics moved by %+v", got)
	}
}

type cancellingBus struct {
	fakeBus
	cancel context.CancelFunc
	after  int
	calls  int
	mu     sync.Mutex
}

func (c *cancellingBus) PublishWithID(ctx context.Context, subject events.Subject, id string, msg proto.Message) error {
	c.mu.Lock()
	c.calls++
	n := c.calls
	c.mu.Unlock()
	if n > c.after {
		c.cancel()
		<-ctx.Done()
		return ctx.Err()
	}
	return c.fakeBus.PublishWithID(ctx, subject, id, msg)
}

func TestPinShutdownKeepsWhatWasPublishedAndCountsIt(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 3)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	bus := &cancellingBus{cancel: cancel, after: 1}
	before := pinSnapshot(t)
	if err := NewRelay(pool, bus, nil).PublishPending(ctx); err != nil {
		t.Fatal(err)
	}
	if got := pinSnapshot(t).since(before); got != (pinMetrics{ok: 1, batches: 1}) {
		t.Fatalf("metrics moved by %+v", got)
	}
	stored := rows(t, pool)
	if !stored[0].published || stored[1].published || stored[1].attempts != 0 || stored[1].lastError != nil ||
		stored[2].attempts != 0 {
		t.Fatalf("rows after a shutdown = %+v", stored)
	}
}

func TestPinShutdownBeforeAnyPublishRecordsNothing(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 2)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	bus := &cancellingBus{cancel: cancel, after: 0}
	before := pinSnapshot(t)
	if err := NewRelay(pool, bus, nil).PublishPending(ctx); err != nil {
		t.Fatal(err)
	}
	if got := pinSnapshot(t).since(before); got != (pinMetrics{}) {
		t.Fatalf("metrics moved by %+v", got)
	}
	for _, r := range rows(t, pool) {
		if r.published || r.attempts != 0 || r.lastError != nil {
			t.Fatalf("row after a shutdown = %+v", r)
		}
	}
}

func TestPinRunWaitsOneIntervalBeforeTheFirstBatch(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 1)
	bus := &fakeBus{}
	relay := NewRelay(pool, bus, nil)
	relay.interval = 300 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	started := time.Now()
	go func() {
		relay.Run(ctx)
		close(done)
	}()
	time.Sleep(150 * time.Millisecond)
	bus.mu.Lock()
	early := len(bus.sent)
	bus.mu.Unlock()
	if early != 0 {
		t.Fatalf("Run published %d rows within %v, before its first interval", early, time.Since(started))
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		bus.mu.Lock()
		n := len(bus.sent)
		bus.mu.Unlock()
		if n == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("Run never published")
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	<-done
}

func TestPinRetryDelayAtTheInt32Extremes(t *testing.T) {
	if got := RetryDelay(math.MinInt32); got != time.Second {
		t.Errorf("RetryDelay(MinInt32) = %v, want 1s", got)
	}
	if got := RetryDelay(math.MaxInt32); got != 300*time.Second {
		t.Errorf("RetryDelay(MaxInt32) = %v, want 300s", got)
	}
}
