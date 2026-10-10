package outbox

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
)

const (
	rowID       = "11111111-1111-4111-8111-111111111111"
	traceParent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
)

var familyRegistry = Registry{
	events.SubjectFamilyMemberInvited: func() proto.Message { return &familyv1.MemberInvitedEvent{} },
	events.SubjectFamilyMemberJoined:  func() proto.Message { return &familyv1.MemberJoinedEvent{} },
	events.SubjectFamilyMemberRemoved: func() proto.Message { return &familyv1.MemberRemovedEvent{} },
}

var financeRegistry = Registry{
	events.SubjectFinanceTransactionCreated:        func() proto.Message { return &financev1.TransactionCreatedEvent{} },
	events.Subject("finance.installment.paid_off"): func() proto.Message { return &financev1.InstallmentPaidOffEvent{} },
}

type claim struct {
	limit int
	lease time.Duration
}

type failure struct {
	id         string
	cause      string
	retryAfter time.Duration
}

type leaseStore struct {
	mu        sync.Mutex
	rows      []Row
	claims    []claim
	failures  []failure
	dead      map[string]string
	marked    []string
	deadlines []bool
	claimErr  error
	markErr   error
	recordErr error
	deadErr   error
}

func (s *leaseStore) deadline(ctx context.Context) {
	_, ok := ctx.Deadline()
	s.deadlines = append(s.deadlines, ok)
}

func (s *leaseStore) Claim(_ context.Context, limit int, lease time.Duration) ([]Row, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.claims = append(s.claims, claim{limit, lease})
	if s.claimErr != nil {
		return nil, s.claimErr
	}
	n := min(limit, len(s.rows))
	rows := s.rows[:n]
	s.rows = s.rows[n:]
	return rows, nil
}

func (s *leaseStore) MarkPublished(ctx context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deadline(ctx)
	s.marked = append(s.marked, id)
	return s.markErr
}

func (s *leaseStore) RecordFailure(ctx context.Context, id string, cause error, retryAfter time.Duration) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deadline(ctx)
	s.failures = append(s.failures, failure{id, cause.Error(), retryAfter})
	return s.recordErr
}

func (s *leaseStore) DeadLetter(ctx context.Context, id string, lastError string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deadline(ctx)
	if s.dead == nil {
		s.dead = map[string]string{}
	}
	s.dead[id] = lastError
	return s.deadErr
}

type published struct {
	subject     events.Subject
	id          string
	msg         proto.Message
	traceParent string
	deadline    time.Duration
}

type publisher struct {
	mu  sync.Mutex
	err error
	got []published
}

func (p *publisher) PublishWithID(ctx context.Context, subject events.Subject, id string, msg proto.Message) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	tp := ""
	if v := events.TraceParent(ctx); v != nil {
		tp = *v
	}
	deadline, _ := ctx.Deadline()
	p.got = append(p.got, published{subject, id, msg, tp, time.Until(deadline)})
	return p.err
}

func binaryPayload(t *testing.T, m proto.Message) []byte {
	t.Helper()
	b, err := proto.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func jsonPayload(t *testing.T, m proto.Message) []byte {
	t.Helper()
	b, err := protojson.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func row(subject events.Subject, payload []byte, attempts int64) Row {
	tp := traceParent
	return Row{ID: rowID, Subject: string(subject), Payload: payload, Attempts: attempts, TraceParent: &tp, CreatedAt: time.Now()}
}

func workerItems(t *testing.T, worker rpc.Worker, result string) float64 {
	t.Helper()
	return scrape(t, `worker_items_total{result="`+result+`",worker="`+string(worker)+`"} `)
}

func scrape(t *testing.T, prefix string) float64 {
	t.Helper()
	rec := httptest.NewRecorder()
	rpc.MetricsHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	scanner := bufio.NewScanner(rec.Body)
	for scanner.Scan() {
		if value, ok := strings.CutPrefix(scanner.Text(), prefix); ok {
			f, err := strconv.ParseFloat(value, 64)
			if err != nil {
				t.Fatal(err)
			}
			return f
		}
	}
	return 0
}

func logger(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
}

func familyRelay(s Store, p Publisher, worker rpc.Worker, log *slog.Logger) *Relay {
	o := Options{Service: "family", Store: s, Registry: familyRegistry, Codec: Binary, Worker: worker, Log: log, Batch: 50}
	if p != nil {
		o.Publisher = p
	}
	return New(o)
}

func financeRelay(s Store, p Publisher, worker rpc.Worker, log *slog.Logger) *Relay {
	o := Options{Service: "finance", Store: s, Registry: financeRegistry, Codec: JSON, Worker: worker, Log: log,
		Batch: 1, PersistTimeout: 10 * time.Second}
	if p != nil {
		o.Publisher = p
	}
	return New(o)
}

func discard() *slog.Logger { return slog.New(slog.DiscardHandler) }

var workers atomic.Int64

func uniqueWorker(name string) rpc.Worker {
	return rpc.Worker(name + "_" + strconv.FormatInt(workers.Add(1), 10))
}

func TestLeasePublishesWithTheRowIDAndTraceParent(t *testing.T) {
	worker := uniqueWorker("test_lease_publish")
	event := &familyv1.MemberJoinedEvent{FamilyId: "f", UserId: "u", Revision: 2}
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberJoined, binaryPayload(t, event), 0)}}
	pub := &publisher{}
	if err := familyRelay(store, pub, worker, discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(pub.got) != 1 {
		t.Fatalf("published %d", len(pub.got))
	}
	got := pub.got[0]
	if got.subject != events.SubjectFamilyMemberJoined || got.id != rowID || got.traceParent != traceParent || !proto.Equal(got.msg, event) {
		t.Fatalf("published %+v", got)
	}
	if got.deadline <= 9*time.Second || got.deadline > 10*time.Second {
		t.Fatalf("publish timeout = %v, want 10 s", got.deadline)
	}
	if !slices.Equal(store.marked, []string{rowID}) || len(store.failures) != 0 {
		t.Fatalf("marked=%v failures=%v", store.marked, store.failures)
	}
	if workerItems(t, worker, "ok") != 1 || workerItems(t, worker, "error") != 0 {
		t.Fatal("worker_items_total did not count one ok item")
	}
	if want := []claim{{50, time.Minute}, {50, time.Minute}}; !slices.Equal(store.claims, want) {
		t.Fatalf("claims = %v, want %v", store.claims, want)
	}
}

func TestLeaseWithoutATraceParentPublishesPlainly(t *testing.T) {
	r := row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)
	r.TraceParent = nil
	pub := &publisher{}
	if err := familyRelay(&leaseStore{rows: []Row{r}}, pub, "test_lease_plain", discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(pub.got) != 1 || pub.got[0].traceParent != "" {
		t.Fatalf("published %+v", pub.got)
	}
}

func TestClaimSizeIsAnOption(t *testing.T) {
	store := &leaseStore{}
	if err := financeRelay(store, &publisher{}, "test_claim_size", discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if want := []claim{{1, time.Minute}}; !slices.Equal(store.claims, want) {
		t.Fatalf("claims = %v, want %v", store.claims, want)
	}
	store = &leaseStore{}
	if err := New(Options{Store: store, Lease: 2 * time.Minute}).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if want := []claim{{1, 2 * time.Minute}}; !slices.Equal(store.claims, want) {
		t.Fatalf("default claims = %v, want %v", store.claims, want)
	}
}

func TestRetryLadder(t *testing.T) {
	want := []time.Duration{
		time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second, 32 * time.Second,
		64 * time.Second, 128 * time.Second, 256 * time.Second, 5 * time.Minute, 5 * time.Minute,
	}
	for attempts, delay := range want {
		if got := RetryDelay(int64(attempts)); got != delay {
			t.Fatalf("RetryDelay(%d) = %v, want %v", attempts, got, delay)
		}
	}
	if RetryDelay(1000) != 5*time.Minute || RetryDelay(-1) != time.Second {
		t.Fatal("the ladder must stay within 1 s and 5 min")
	}

	worker := uniqueWorker("test_retry_ladder")
	for attempts, delay := range want {
		store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), int64(attempts))}}
		before := workerItems(t, worker, "error")
		if err := familyRelay(store, &publisher{err: errors.New("nats: timeout")}, worker, discard()).Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(store.failures) != 1 || store.failures[0].retryAfter != delay || store.failures[0].cause != "nats: timeout" ||
			store.failures[0].id != rowID || len(store.marked) != 0 || len(store.dead) != 0 {
			t.Fatalf("attempts %d: failures=%+v marked=%v dead=%v", attempts, store.failures, store.marked, store.dead)
		}
		if got := workerItems(t, worker, "error") - before; got != 1 {
			t.Fatalf("attempts %d: error items grew by %v", attempts, got)
		}
	}

	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 3)}}
	custom := New(Options{Service: "notes", Store: store, Registry: familyRegistry, Publisher: &publisher{err: errors.New("down")},
		RetryDelay: func(attempts int64) time.Duration { return time.Duration(attempts) * time.Hour }})
	if err := custom.Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if store.failures[0].retryAfter != 3*time.Hour {
		t.Fatalf("custom ladder = %v", store.failures[0].retryAfter)
	}
}

func TestWithoutABusRecordsAFailure(t *testing.T) {
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)}}
	var buf bytes.Buffer
	if err := familyRelay(store, nil, "test_no_bus", logger(&buf)).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(store.failures) != 1 || store.failures[0].cause != "family outbox: event bus unavailable" || store.failures[0].retryAfter != time.Second {
		t.Fatalf("failures = %+v", store.failures)
	}
	want := `level=WARN msg="family outbox publish failed" id=` + rowID +
		` subject=family.member.invited error="family outbox: event bus unavailable"` + "\n"
	if buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
}

func TestDeadLettersACorruptPayloadExactlyAtMaxPoisonAttempts(t *testing.T) {
	corrupt := []byte{0xff, 0xff, 0xff}
	for attempts := int64(0); attempts < DefaultMaxPoisonAttempts-1; attempts++ {
		store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberJoined, corrupt, attempts)}}
		if err := familyRelay(store, &publisher{}, "test_poison", discard()).Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(store.dead) != 0 || len(store.failures) != 1 ||
			!strings.HasPrefix(store.failures[0].cause, "family outbox: decode family.member.joined: corrupt payload: ") {
			t.Fatalf("attempts %d: dead=%v failures=%+v", attempts, store.dead, store.failures)
		}
	}
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberJoined, corrupt, DefaultMaxPoisonAttempts-1)}}
	var buf bytes.Buffer
	pub := &publisher{}
	if err := familyRelay(store, pub, "test_poison", logger(&buf)).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	lastError := store.dead[rowID]
	if !strings.HasPrefix(lastError, "dead-lettered: family outbox: decode family.member.joined: corrupt payload: ") ||
		len(store.failures) != 0 || len(pub.got) != 0 || len(store.marked) != 0 {
		t.Fatalf("dead=%v failures=%+v published=%d", store.dead, store.failures, len(pub.got))
	}
	if !strings.HasPrefix(buf.String(), `level=ERROR msg="family outbox row dead-lettered" id=`+rowID+` subject=family.member.joined error="family outbox: decode`) {
		t.Fatalf("log = %q", buf.String())
	}

	store = &leaseStore{rows: []Row{row(events.SubjectFamilyMemberJoined, corrupt, 9)}, deadErr: errors.New("conn closed")}
	buf.Reset()
	if err := familyRelay(store, pub, "test_poison", logger(&buf)).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if want := `level=ERROR msg="family outbox dead-letter failed" id=` + rowID + ` error="conn closed"` + "\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}

	store = &leaseStore{rows: []Row{row(events.SubjectFamilyMemberJoined, corrupt, 40)}}
	never := New(Options{Service: "notes", Store: store, Registry: familyRegistry, Publisher: pub, MaxPoisonAttempts: -1})
	if err := never.Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(store.dead) != 0 || len(store.failures) != 1 {
		t.Fatalf("a relay without dead-lettering dead-lettered: %v", store.dead)
	}
}

func TestUnknownFields(t *testing.T) {
	binaryWithUnknown := append(binaryPayload(t, &familyv1.MemberInvitedEvent{InvitationId: "inv"}), 0xf8, 0x3f, 0x01)
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryWithUnknown, 0)}}
	pub := &publisher{}
	if err := familyRelay(store, pub, "test_unknown", discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(pub.got) != 1 || len(store.failures) != 0 {
		t.Fatalf("binary with unknown fields: published=%d failures=%+v", len(pub.got), store.failures)
	}

	jsonWithUnknown := []byte(`{"transactionId":"t","fromANewerBuild":true}`)
	for _, attempts := range []int64{0, DefaultMaxPoisonAttempts - 1, 40} {
		store := &leaseStore{rows: []Row{row(events.SubjectFinanceTransactionCreated, jsonWithUnknown, attempts)}}
		pub := &publisher{}
		if err := financeRelay(store, pub, "test_unknown", discard()).Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(store.dead) != 0 || len(store.failures) != 1 || len(pub.got) != 0 {
			t.Fatalf("attempts %d: dead=%v failures=%+v", attempts, store.dead, store.failures)
		}
		cause := store.failures[0].cause
		if !strings.HasPrefix(cause, "finance outbox: decode finance.transaction.created: ") || strings.Contains(cause, "corrupt payload") {
			t.Fatalf("cause = %q", cause)
		}
	}

	store = &leaseStore{rows: []Row{row(events.SubjectFinanceTransactionCreated, []byte(`{"transactionId":`), DefaultMaxPoisonAttempts-1)}}
	if err := financeRelay(store, &publisher{}, "test_unknown", discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(store.dead[rowID], "dead-lettered: finance outbox: decode finance.transaction.created: corrupt payload: ") {
		t.Fatalf("corrupt json was not dead-lettered: %v", store.dead)
	}
}

func TestUnsupportedSubjectIsRetriedForever(t *testing.T) {
	for _, attempts := range []int64{0, DefaultMaxPoisonAttempts - 1, 100} {
		store := &leaseStore{rows: []Row{row("family.member.promoted", []byte{0xff}, attempts)}}
		if err := familyRelay(store, &publisher{}, "test_unsupported", discard()).Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(store.dead) != 0 || len(store.failures) != 1 || store.failures[0].cause != `family outbox: unsupported subject "family.member.promoted"` {
			t.Fatalf("attempts %d: dead=%v failures=%+v", attempts, store.dead, store.failures)
		}
	}
}

func TestAckFailureKeepsTheRowPending(t *testing.T) {
	worker := uniqueWorker("test_ack_failure")
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)},
		markErr: errors.New("conn reset")}
	var buf bytes.Buffer
	pub := &publisher{}
	if err := familyRelay(store, pub, worker, logger(&buf)).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(pub.got) != 1 || len(store.failures) != 0 || len(store.dead) != 0 {
		t.Fatalf("published=%d failures=%+v dead=%v", len(pub.got), store.failures, store.dead)
	}
	if want := `level=WARN msg="family outbox ack persistence failed" id=` + rowID + ` error="conn reset"` + "\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
	if workerItems(t, worker, "error") != 1 || workerItems(t, worker, "ok") != 0 {
		t.Fatal("an unacknowledged row must count as an error")
	}

	store = &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)},
		recordErr: errors.New("conn reset")}
	buf.Reset()
	if err := familyRelay(store, &publisher{err: errors.New("nats down")}, worker, logger(&buf)).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := `level=ERROR msg="family outbox retry state failed" id=` + rowID + ` error="conn reset"` + "\n" +
		`level=WARN msg="family outbox publish failed" id=` + rowID + ` subject=family.member.invited error="nats down"` + "\n"
	if buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
}

func TestPersistTimeoutIsAnOption(t *testing.T) {
	for _, c := range []struct {
		relay    func(Store, Publisher, rpc.Worker, *slog.Logger) *Relay
		deadline bool
	}{{familyRelay, false}, {financeRelay, true}} {
		payload := binaryPayload(t, &familyv1.MemberInvitedEvent{})
		subject := events.SubjectFamilyMemberInvited
		if c.deadline {
			payload = jsonPayload(t, &financev1.TransactionCreatedEvent{})
			subject = events.SubjectFinanceTransactionCreated
		}
		store := &leaseStore{rows: []Row{row(subject, payload, 0), row(subject, payload, 0), row(subject, []byte{0}, 9)}}
		pub := &publisher{}
		r := c.relay(store, pub, "test_persist_timeout", discard())
		if err := r.Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		pub.err = errors.New("down")
		store.rows = []Row{row(subject, payload, 0)}
		if err := r.Drain(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(store.deadlines) != 4 {
			t.Fatalf("persist calls = %d", len(store.deadlines))
		}
		for _, d := range store.deadlines {
			if d != c.deadline {
				t.Fatalf("persist deadline = %v, want %v", d, c.deadline)
			}
		}
	}
}

func TestClaimFailure(t *testing.T) {
	worker := uniqueWorker("test_claim_failure")
	store := &leaseStore{claimErr: errors.New("pool closed")}
	var buf bytes.Buffer
	err := familyRelay(store, &publisher{}, worker, logger(&buf)).Drain(context.Background())
	if err == nil || err.Error() != "pool closed" {
		t.Fatalf("Drain = %v", err)
	}
	if want := `level=WARN msg="family outbox claim failed" error="pool closed"` + "\n"; buf.String() != want {
		t.Fatalf("log = %q, want %q", buf.String(), want)
	}
	if got := scrape(t, `worker_batch_errors_total{worker="`+string(worker)+`"} `); got != 1 {
		t.Fatalf("batch errors = %v", got)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	buf.Reset()
	if _, err := familyRelay(store, &publisher{}, worker, logger(&buf)).ProcessOne(ctx); err == nil || buf.Len() != 0 {
		t.Fatalf("a claim failing on shutdown is not logged: err=%v log=%q", err, buf.String())
	}
}

func TestProcessesEveryClaimedRowInOrder(t *testing.T) {
	var rows []Row
	for i := range 120 {
		r := row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{InvitationId: strconv.Itoa(i)}), 0)
		r.ID = strconv.Itoa(i)
		rows = append(rows, r)
	}
	store := &leaseStore{rows: rows}
	pub := &publisher{}
	if err := familyRelay(store, pub, "test_order", discard()).Drain(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(store.claims) != 4 || len(pub.got) != 120 {
		t.Fatalf("claims=%d published=%d", len(store.claims), len(pub.got))
	}
	for i, p := range pub.got {
		if p.id != strconv.Itoa(i) {
			t.Fatalf("published %s at %d", p.id, i)
		}
	}
}

func TestOldestPendingGauge(t *testing.T) {
	worker := uniqueWorker("test_oldest_pending")
	r := row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)
	r.CreatedAt = time.Now().Add(-time.Hour)
	young := r
	young.CreatedAt = time.Time{}
	store := &leaseStore{rows: []Row{young, r}}
	relay := familyRelay(store, &publisher{}, worker, discard())
	if _, err := relay.ProcessOne(context.Background()); err != nil {
		t.Fatal(err)
	}
	gauge := `worker_oldest_pending_age_seconds{worker="` + string(worker) + `"} `
	if got := scrape(t, gauge); got < 3599 || got > 3700 {
		t.Fatalf("oldest pending = %v, want about an hour", got)
	}
	if worked, err := relay.ProcessOne(context.Background()); worked || err != nil {
		t.Fatalf("empty claim: worked=%v err=%v", worked, err)
	}
	if got := scrape(t, gauge); got != 0 {
		t.Fatalf("oldest pending after an empty claim = %v", got)
	}
}

func TestRunDrainsAndStops(t *testing.T) {
	store := &leaseStore{rows: []Row{row(events.SubjectFamilyMemberInvited, binaryPayload(t, &familyv1.MemberInvitedEvent{}), 0)}}
	pub := &publisher{}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	r := New(Options{Service: "family", Store: store, Registry: familyRegistry, Publisher: pub, Interval: 5 * time.Millisecond})
	go func() {
		defer close(done)
		r.Run(ctx)
	}()
	deadline := time.Now().Add(5 * time.Second)
	for {
		store.mu.Lock()
		claims := len(store.claims)
		store.mu.Unlock()
		if claims >= 3 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("Run did not keep claiming on its interval")
		}
		time.Sleep(time.Millisecond)
	}
	cancel()
	<-done
	if len(pub.got) != 1 {
		t.Fatalf("published %d", len(pub.got))
	}
	cancelled, stop := context.WithCancel(context.Background())
	stop()
	r.Run(cancelled)
}

func TestDecode(t *testing.T) {
	r := New(Options{Service: "finance", Registry: financeRegistry, Codec: JSON})
	event := &financev1.InstallmentPaidOffEvent{InstallmentId: "i"}
	msg, err := r.Decode("finance.installment.paid_off", jsonPayload(t, event))
	if err != nil || !proto.Equal(msg, event) {
		t.Fatalf("Decode = %v, %v", msg, err)
	}
	if _, err := r.Decode("finance.unknown", nil); err == nil || err.Error() != `finance outbox: unsupported subject "finance.unknown"` {
		t.Fatalf("unsupported = %v", err)
	}
	if _, err := r.Decode(events.SubjectFinanceTransactionCreated, []byte("{")); !errors.Is(err, ErrCorruptPayload) {
		t.Fatalf("corrupt = %v", err)
	}

	recipes := New(Options{
		Registry: familyRegistry,
		Codec:    JSON,
		UnsupportedSubject: func(s events.Subject) error {
			return errors.New("unknown recipes event subject " + strconv.Quote(string(s)))
		},
		DecodeError: func(s events.Subject, err error) error {
			return errors.Join(errors.New("decode recipes event "+strconv.Quote(string(s))), err)
		},
	})
	if _, err := recipes.Decode("recipes.x", nil); err == nil || err.Error() != `unknown recipes event subject "recipes.x"` {
		t.Fatalf("recipes unsupported = %v", err)
	}
	if _, err := recipes.Decode(events.SubjectFamilyMemberJoined, []byte("{")); !errors.Is(err, ErrCorruptPayload) ||
		!strings.HasPrefix(err.Error(), `decode recipes event "family.member.joined"`) {
		t.Fatalf("recipes decode = %v", err)
	}
}

func TestServiceLogs(t *testing.T) {
	got := ServiceLogs("finance")
	want := Logs{
		IDKey:            "id",
		ClaimFailed:      "finance outbox claim failed",
		RelayFailed:      "finance outbox relay failed",
		DeadLettered:     "finance outbox row dead-lettered",
		DeadLetterFailed: "finance outbox dead-letter failed",
		RetryStateFailed: "finance outbox retry state failed",
		PublishFailed:    "finance outbox publish failed",
		AckFailed:        "finance outbox ack persistence failed",
	}
	if got != want {
		t.Fatalf("logs:\n got %+v\nwant %+v", got, want)
	}
}
