package outbox

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

type memRow struct {
	Row
	published bool
	lastError string
	retry     time.Duration
}

type memTx struct {
	rows      []memRow
	claims    []claim
	commits   int
	rollbacks int
	beginErr  error
	markErr   error
	recordErr error
	deadErr   error
	commitErr error
}

type memView struct {
	rows []memRow
	tx   *memTx
}

func (m *memTx) InTx(ctx context.Context, fn func(Store) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if m.beginErr != nil {
		return m.beginErr
	}
	view := &memView{rows: slices.Clone(m.rows), tx: m}
	if err := fn(view); err != nil {
		m.rollbacks++
		return err
	}
	if m.commitErr != nil {
		m.rollbacks++
		return m.commitErr
	}
	m.commits++
	m.rows = view.rows
	return nil
}

func (v *memView) find(id string) *memRow {
	for i := range v.rows {
		if v.rows[i].ID == id {
			return &v.rows[i]
		}
	}
	return nil
}

func (v *memView) Claim(_ context.Context, limit int, lease time.Duration) ([]Row, error) {
	v.tx.claims = append(v.tx.claims, claim{limit, lease})
	var out []Row
	for _, r := range v.rows {
		if !r.published && len(out) < limit {
			out = append(out, r.Row)
		}
	}
	return out, nil
}

func (v *memView) MarkPublished(_ context.Context, id string) error {
	if v.tx.markErr != nil {
		return fmt.Errorf("mark recipe event published: %w", v.tx.markErr)
	}
	v.find(id).published = true
	return nil
}

func (v *memView) RecordFailure(_ context.Context, id string, cause error, retryAfter time.Duration) error {
	if v.tx.recordErr != nil {
		return fmt.Errorf("record recipe event failure after %w: %w", cause, v.tx.recordErr)
	}
	r := v.find(id)
	r.Attempts++
	r.lastError = cause.Error()
	r.retry = retryAfter
	return nil
}

func (v *memView) DeadLetter(_ context.Context, id string, lastError string) error {
	if v.tx.deadErr != nil {
		return fmt.Errorf("dead-letter recipe event: %w", v.tx.deadErr)
	}
	r := v.find(id)
	r.Attempts++
	r.published = true
	r.lastError = lastError
	return nil
}

var recipesLogs = Logs{
	IDKey:         "event_id",
	RelayFailed:   "recipes outbox relay failed",
	DeadLettered:  "recipe event dead-lettered",
	PublishFailed: "recipe event publish failed",
}

func recipesRelay(tx TxStore, p Publisher, worker rpc.Worker, buf *bytes.Buffer) *Relay {
	log := discard()
	if buf != nil {
		log = logger(buf)
	}
	return New(Options{
		Tx: tx, Publisher: p, Registry: familyRegistry, Codec: Binary, Worker: worker, Log: log, Logs: &recipesLogs,
		UnsupportedSubject: func(s events.Subject) error { return fmt.Errorf("unknown recipes event subject %q", s) },
		DecodeError:        func(s events.Subject, err error) error { return fmt.Errorf("decode recipes event %q: %w", s, err) },
	})
}

func memRows(t *testing.T, n int) []memRow {
	t.Helper()
	var rows []memRow
	for i := range n {
		r := row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{InvitationId: fmt.Sprint(i)}), 0)
		r.ID = fmt.Sprintf("row-%d", i)
		rows = append(rows, memRow{Row: r})
	}
	return rows
}

func TestTxPublishesAndMarksOneRowPerTransaction(t *testing.T) {
	worker := uniqueWorker("test_tx_publish")
	tx := &memTx{rows: memRows(t, 3)}
	pub := &publisher{}
	r := recipesRelay(tx, pub, worker, nil)
	worked, err := r.ProcessOne(context.Background())
	if !worked || err != nil {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	if len(pub.got) != 1 || pub.got[0].id != "row-0" || pub.got[0].traceParent != traceParent || !tx.rows[0].published || tx.rows[1].published {
		t.Fatalf("published=%+v rows=%+v", pub.got, tx.rows)
	}
	if want := []claim{{1, time.Minute}}; !slices.Equal(tx.claims, want) {
		t.Fatalf("claims = %v", tx.claims)
	}
	if err := r.Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for _, p := range pub.got {
		ids = append(ids, p.id)
	}
	if !slices.Equal(ids, []string{"row-0", "row-1", "row-2"}) || tx.commits != 4 {
		t.Fatalf("published %v in %d commits", ids, tx.commits)
	}
	if workerItems(t, worker, "ok") != 3 || workerItems(t, worker, "error") != 0 {
		t.Fatal("worker_items_total did not count three ok items")
	}
	if worked, err := r.ProcessOne(context.Background()); worked || err != nil {
		t.Fatalf("empty outbox: %v %v", worked, err)
	}
}

func TestTxPublishFailureIsRecordedInTheTransaction(t *testing.T) {
	worker := uniqueWorker("test_tx_failure")
	tx := &memTx{rows: memRows(t, 2)}
	var buf bytes.Buffer
	r := recipesRelay(tx, &publisher{err: errors.New("nats: timeout")}, worker, &buf)
	worked, err := r.ProcessOne(context.Background())
	if !worked || err != nil {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	got := tx.rows[0]
	if got.published || got.Attempts != 1 || got.lastError != "nats: timeout" || got.retry != time.Second || tx.commits != 1 {
		t.Fatalf("row = %+v commits=%d", got, tx.commits)
	}
	if want := `level=WARN msg="recipe event publish failed" event_id=row-0 subject=family.member.invited error="nats: timeout"` + "\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
	if workerItems(t, worker, "error") != 1 {
		t.Fatal("a failed publish must count as an error item")
	}
}

func TestTxDeadLetter(t *testing.T) {
	tx := &memTx{rows: []memRow{{Row: row(events.SubjectFamilyMemberJoined, []byte{0xff, 0xff}, DefaultMaxPoisonAttempts-1)}}}
	var buf bytes.Buffer
	pub := &publisher{}
	worked, err := recipesRelay(tx, pub, "test_tx_dead", &buf).ProcessOne(context.Background())
	if !worked || err != nil {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	got := tx.rows[0]
	if !got.published || !strings.HasPrefix(got.lastError, `dead-lettered: decode recipes event "family.member.joined": corrupt payload: `) || len(pub.got) != 0 {
		t.Fatalf("row = %+v", got)
	}
	if !strings.HasPrefix(buf.String(), `level=ERROR msg="recipe event dead-lettered" event_id=`+rowID+` subject=family.member.joined error=`) {
		t.Fatalf("log = %q", buf.String())
	}

	tx = &memTx{rows: []memRow{{Row: row(events.SubjectFamilyMemberJoined, []byte{0xff, 0xff}, 3)}}}
	if _, err := recipesRelay(tx, pub, "test_tx_dead", nil).ProcessOne(context.Background()); err != nil {
		t.Fatal(err)
	}
	if tx.rows[0].published || tx.rows[0].Attempts != 4 {
		t.Fatalf("below the threshold: %+v", tx.rows[0])
	}
}

func TestTxPersistenceFailuresRollBack(t *testing.T) {
	worker := uniqueWorker("test_tx_rollback")
	cases := []struct {
		name string
		tx   *memTx
		pub  *publisher
		want string
	}{
		{"ack", &memTx{markErr: errors.New("conn reset")}, &publisher{}, "mark recipe event published: conn reset"},
		{"record", &memTx{recordErr: errors.New("conn reset")}, &publisher{err: errors.New("nats down")},
			"record recipe event failure after nats down: conn reset"},
		{"commit", &memTx{commitErr: errors.New("serialization failure")}, &publisher{}, "serialization failure"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			c.tx.rows = memRows(t, 1)
			before := workerItems(t, worker, "error")
			batchErrors := scrape(t, `worker_batch_errors_total{worker="`+string(worker)+`"} `)
			worked, err := recipesRelay(c.tx, c.pub, worker, nil).ProcessOne(context.Background())
			if !worked || err == nil || err.Error() != c.want {
				t.Fatalf("ProcessOne = %v, %v; want %q", worked, err, c.want)
			}
			if r := c.tx.rows[0]; r.published || r.Attempts != 0 || c.tx.rollbacks != 1 {
				t.Fatalf("row not rolled back: %+v rollbacks=%d", r, c.tx.rollbacks)
			}
			if workerItems(t, worker, "error")-before != 1 || scrape(t, `worker_batch_errors_total{worker="`+string(worker)+`"} `)-batchErrors != 1 {
				t.Fatal("a rolled-back row must count as one error item in a failed batch")
			}
		})
	}
	if errors.Is(errors.New("x"), ErrCorruptPayload) {
		t.Fatal("sanity")
	}
}

func TestTxDrainFailsOnACanceledContext(t *testing.T) {
	worker := uniqueWorker("test_tx_canceled")
	tx := &memTx{rows: memRows(t, 2)}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := recipesRelay(tx, &publisher{}, worker, nil).Drain(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("Drain = %v, want context.Canceled", err)
	}
	if got := scrape(t, `worker_batch_errors_total{worker="`+string(worker)+`"} `); got != 0 {
		t.Fatalf("a shutdown must not count as a failed batch: %v", got)
	}
}

func TestTxRunLogsAndKeepsGoing(t *testing.T) {
	tx := &memTx{rows: memRows(t, 3), beginErr: errors.New("pool closed")}
	var buf bytes.Buffer
	pub := &publisher{}
	r := New(Options{Tx: tx, Publisher: pub, Registry: familyRegistry, Log: logger(&buf), Logs: &recipesLogs, Interval: 5 * time.Millisecond})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	r.Run(ctx)
	if !strings.HasPrefix(buf.String(), `level=ERROR msg="recipes outbox relay failed" error="pool closed"`) {
		t.Fatalf("log = %q", buf.String())
	}
	tx.beginErr = nil
	ctx, cancel = context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		r.Run(ctx)
	}()
	deadline := time.Now().Add(5 * time.Second)
	for !func() bool {
		pub.mu.Lock()
		defer pub.mu.Unlock()
		return len(pub.got) == 3
	}() {
		if time.Now().After(deadline) {
			t.Fatal("Run did not publish every row")
		}
		time.Sleep(time.Millisecond)
	}
	cancel()
	<-done
}

func TestTxBatchStopsAtTheFirstUnpublishedRow(t *testing.T) {
	tx := &memTx{rows: memRows(t, 3)}
	tx.rows[1].Payload = []byte{0xff, 0xff}
	pub := &publisher{}
	r := New(Options{Service: "notes", Tx: tx, Publisher: pub, Registry: familyRegistry, Batch: 50, Worker: "test_tx_batch"})
	worked, err := r.ProcessOne(context.Background())
	if !worked || err != nil {
		t.Fatalf("ProcessOne = %v, %v", worked, err)
	}
	if len(pub.got) != 1 || !tx.rows[0].published || tx.rows[1].Attempts != 1 || tx.rows[2].published {
		t.Fatalf("published=%d rows=%+v", len(pub.got), tx.rows)
	}
	if !proto.Equal(pub.got[0].msg, &familyv1.MemberInvitedEvent{InvitationId: "0"}) {
		t.Fatalf("message = %v", pub.got[0].msg)
	}
}

type cancelingPublisher struct {
	cancel context.CancelFunc
	calls  int
}

func (p *cancelingPublisher) PublishWithID(ctx context.Context, _ events.Subject, _ string, _ proto.Message) error {
	p.calls++
	if p.calls == 2 {
		p.cancel()
		return ctx.Err()
	}
	return nil
}

func TestTxStopOnShutdownKeepsTheBatchWithoutRecordingTheCanceledRow(t *testing.T) {
	for _, stop := range []bool{false, true} {
		tx := &memTx{rows: memRows(t, 3)}
		ctx, cancel := context.WithCancel(context.Background())
		pub := &cancelingPublisher{cancel: cancel}
		r := New(Options{Service: "notes", Tx: tx, Publisher: pub, Registry: familyRegistry, Batch: 50,
			Worker: uniqueWorker("test_tx_shutdown"), Log: discard(), StopOnShutdown: stop})
		worked, err := r.ProcessOne(ctx)
		if !worked || err != nil {
			t.Fatalf("stop=%v: ProcessOne = %v, %v", stop, worked, err)
		}
		if !tx.rows[0].published || tx.rows[1].published || tx.rows[2].published || tx.commits != 1 {
			t.Fatalf("stop=%v: rows=%+v commits=%d", stop, tx.rows, tx.commits)
		}
		wantAttempts := int64(1)
		if stop {
			wantAttempts = 0
		}
		if tx.rows[1].Attempts != wantAttempts {
			t.Fatalf("stop=%v: canceled row attempts = %d, want %d", stop, tx.rows[1].Attempts, wantAttempts)
		}
	}
}
