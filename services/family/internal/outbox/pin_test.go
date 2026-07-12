package outbox

import (
	"bufio"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/libs/go/rpc"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/family/db"
)

const (
	pinRowID       = "11111111-1111-4111-8111-111111111111"
	pinTraceParent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
)

type pinStore struct {
	mu       sync.Mutex
	rows     []db.FamilyEventOutbox
	claimed  bool
	claims   []db.ClaimFamilyOutboxEventsParams
	failures []db.RecordFamilyOutboxFailureParams
	dead     []db.DeadLetterFamilyOutboxParams
	marked   []pgtype.UUID
	markErr  error
	done     func()
}

func (s *pinStore) ClaimFamilyOutboxEvents(_ context.Context, arg db.ClaimFamilyOutboxEventsParams) ([]db.FamilyEventOutbox, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.claims = append(s.claims, arg)
	if !s.claimed {
		s.claimed = true
		return s.rows, nil
	}
	s.done()
	return nil, nil
}

func (s *pinStore) MarkFamilyOutboxPublished(_ context.Context, id pgtype.UUID) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.marked = append(s.marked, id)
	if s.markErr != nil {
		return 0, s.markErr
	}
	return 1, nil
}

func (s *pinStore) RecordFamilyOutboxFailure(_ context.Context, arg db.RecordFamilyOutboxFailureParams) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.failures = append(s.failures, arg)
	return 1, nil
}

func (s *pinStore) DeadLetterFamilyOutbox(_ context.Context, arg db.DeadLetterFamilyOutboxParams) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dead = append(s.dead, arg)
	return 1, nil
}

type pinPublished struct {
	subject     events.Subject
	id          string
	msg         proto.Message
	traceParent string
}

type pinPublisher struct {
	err error
	got []pinPublished
}

func (p *pinPublisher) PublishWithID(ctx context.Context, subject events.Subject, id string, msg proto.Message) error {
	tp := ""
	if v := events.TraceParent(ctx); v != nil {
		tp = *v
	}
	p.got = append(p.got, pinPublished{subject: subject, id: id, msg: msg, traceParent: tp})
	return p.err
}

func pinRun(t *testing.T, store *pinStore, pub Publisher) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	store.done = cancel
	New(store, pub, slog.New(slog.DiscardHandler)).Run(ctx)
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		t.Fatal("the worker did not come back for a second claim")
	}
}

func pinRow(subject events.Subject, payload []byte, attempts int64) db.FamilyEventOutbox {
	tp := pinTraceParent
	return db.FamilyEventOutbox{
		ID: pgconv.MustUUID(pinRowID), Subject: string(subject), Payload: payload, Attempts: attempts,
		TraceParent: &tp, CreatedAt: pgtype.Timestamptz{Time: time.Now(), Valid: true},
	}
}

func pinPayload(t *testing.T, msg proto.Message) []byte {
	t.Helper()
	b, err := proto.Marshal(msg)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func pinWorkerItems(t *testing.T, result string) float64 {
	t.Helper()
	rec := httptest.NewRecorder()
	rpc.MetricsHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, rpc.MetricsPath, nil))
	prefix := `worker_items_total{result="` + result + `",worker="family_outbox"} `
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

func TestPinOutboxPublishesWithTheRowIDAndTraceParent(t *testing.T) {
	okBefore := pinWorkerItems(t, "ok")
	event := &familyv1.MemberJoinedEvent{FamilyId: "family-1", UserId: "user-1", Revision: 4}
	store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberJoined, pinPayload(t, event), 2)}}
	bus := &pinPublisher{}
	pinRun(t, store, bus)

	if len(bus.got) != 1 {
		t.Fatalf("published %d events, want 1", len(bus.got))
	}
	got := bus.got[0]
	if got.id != pinRowID || got.subject != events.SubjectFamilyMemberJoined || got.traceParent != pinTraceParent {
		t.Fatalf("published = %+v", got)
	}
	if !proto.Equal(got.msg, event) {
		t.Fatalf("message = %v, want %v", got.msg, event)
	}
	if len(store.marked) != 1 || pgconv.UUIDString(store.marked[0]) != pinRowID {
		t.Fatalf("marked = %v", store.marked)
	}
	if len(store.failures) != 0 || len(store.dead) != 0 {
		t.Fatalf("failures = %v dead = %v", store.failures, store.dead)
	}
	if got := pinWorkerItems(t, "ok") - okBefore; got != 1 {
		t.Fatalf("worker_items_total{result=ok,worker=family_outbox} grew by %v, want 1", got)
	}
}

func TestPinOutboxClaimsInBatchesOfFiftyWithAMinuteLease(t *testing.T) {
	store := &pinStore{}
	pinRun(t, store, &pinPublisher{})
	want := db.ClaimFamilyOutboxEventsParams{Limit: 50, LeaseFor: pgtype.Interval{Microseconds: time.Minute.Microseconds(), Valid: true}}
	if len(store.claims) == 0 || store.claims[0] != want {
		t.Fatalf("claims = %+v, want %+v", store.claims, want)
	}
}

func TestPinOutboxRetryLadder(t *testing.T) {
	want := []time.Duration{
		time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second, 32 * time.Second,
		64 * time.Second, 128 * time.Second, 256 * time.Second, 5 * time.Minute, 5 * time.Minute,
	}
	payload := pinPayload(t, &familyv1.MemberRemovedEvent{FamilyId: "family-1", UserId: "user-1"})
	for attempts, delay := range want {
		errorBefore := pinWorkerItems(t, "error")
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberRemoved, payload, int64(attempts))}}
		pinRun(t, store, &pinPublisher{err: errors.New("nats: timeout")})
		if len(store.failures) != 1 {
			t.Fatalf("attempts %d: failures = %v", attempts, store.failures)
		}
		f := store.failures[0]
		if f.RetryAfter != (pgtype.Interval{Microseconds: delay.Microseconds(), Valid: true}) {
			t.Errorf("attempts %d: retry after %v, want %v", attempts, time.Duration(f.RetryAfter.Microseconds)*time.Microsecond, delay)
		}
		if f.LastError == nil || *f.LastError != "nats: timeout" || pgconv.UUIDString(f.ID) != pinRowID {
			t.Errorf("attempts %d: failure = %+v", attempts, f)
		}
		if len(store.marked) != 0 || len(store.dead) != 0 {
			t.Fatalf("attempts %d: marked = %v dead = %v", attempts, store.marked, store.dead)
		}
		if got := pinWorkerItems(t, "error") - errorBefore; got != 1 {
			t.Fatalf("attempts %d: worker_items_total{result=error} grew by %v, want 1", attempts, got)
		}
	}
}

func TestPinOutboxWithoutABusRecordsAFailure(t *testing.T) {
	payload := pinPayload(t, &familyv1.MemberJoinedEvent{FamilyId: "family-1"})
	store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberJoined, payload, 0)}}
	pinRun(t, store, nil)
	if len(store.failures) != 1 || *store.failures[0].LastError != "family outbox: event bus unavailable" {
		t.Fatalf("failures = %+v", store.failures)
	}
}

func TestPinOutboxDeadLettersACorruptPayloadExactlyAtMaxPoisonAttempts(t *testing.T) {
	if MaxPoisonAttempts != 5 {
		t.Fatalf("MaxPoisonAttempts = %d, want 5", MaxPoisonAttempts)
	}
	corrupt := []byte{0x0a, 0xff}
	for attempts := int64(0); attempts < 4; attempts++ {
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberJoined, corrupt, attempts)}}
		bus := &pinPublisher{}
		pinRun(t, store, bus)
		if len(store.dead) != 0 || len(store.failures) != 1 || len(bus.got) != 0 {
			t.Fatalf("attempts %d: dead = %v failures = %v published = %d", attempts, store.dead, store.failures, len(bus.got))
		}
		if !strings.HasPrefix(*store.failures[0].LastError, "family outbox: decode family.member.joined: corrupt payload: ") {
			t.Fatalf("attempts %d: last error = %q", attempts, *store.failures[0].LastError)
		}
	}
	for _, attempts := range []int64{4, 9} {
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberJoined, corrupt, attempts)}}
		bus := &pinPublisher{}
		pinRun(t, store, bus)
		if len(store.dead) != 1 || len(store.failures) != 0 || len(bus.got) != 0 || len(store.marked) != 0 {
			t.Fatalf("attempts %d: dead = %v failures = %v published = %d", attempts, store.dead, store.failures, len(bus.got))
		}
		d := store.dead[0]
		if pgconv.UUIDString(d.ID) != pinRowID || d.LastError == nil ||
			!strings.HasPrefix(*d.LastError, "dead-lettered: family outbox: decode family.member.joined: corrupt payload: ") {
			t.Fatalf("attempts %d: dead letter = %+v", attempts, d)
		}
	}
}

func TestPinOutboxPublishesAPayloadWithUnknownFields(t *testing.T) {
	event := &familyv1.MemberJoinedEvent{FamilyId: "family-1", UserId: "user-1"}
	payload := pinPayload(t, event)
	payload = protowire.AppendTag(payload, 999, protowire.VarintType)
	payload = protowire.AppendVarint(payload, 1)
	for _, attempts := range []int64{0, 4, 50} {
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberJoined, payload, attempts)}}
		bus := &pinPublisher{}
		pinRun(t, store, bus)
		if len(store.dead) != 0 || len(store.failures) != 0 || len(bus.got) != 1 || len(store.marked) != 1 {
			t.Fatalf("attempts %d: dead = %v failures = %v published = %d marked = %d",
				attempts, store.dead, store.failures, len(bus.got), len(store.marked))
		}
	}
}

func TestPinOutboxRetriesAnUnsupportedSubjectForever(t *testing.T) {
	for _, attempts := range []int64{0, 4, 10, 100} {
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow("family.member.promoted", []byte{}, attempts)}}
		bus := &pinPublisher{}
		pinRun(t, store, bus)
		if len(store.dead) != 0 || len(store.failures) != 1 || len(bus.got) != 0 {
			t.Fatalf("attempts %d: dead = %v failures = %v published = %d", attempts, store.dead, store.failures, len(bus.got))
		}
		if got := *store.failures[0].LastError; got != `family outbox: unsupported subject "family.member.promoted"` {
			t.Fatalf("attempts %d: last error = %q", attempts, got)
		}
	}
}

func TestPinOutboxAckFailureKeepsTheRowPending(t *testing.T) {
	payload := pinPayload(t, &familyv1.MemberInvitedEvent{InvitationId: "invitation-1"})
	store := &pinStore{
		rows:    []db.FamilyEventOutbox{pinRow(events.SubjectFamilyMemberInvited, payload, 0)},
		markErr: errors.New("connection reset"),
	}
	bus := &pinPublisher{}
	pinRun(t, store, bus)
	if len(bus.got) != 1 || len(store.marked) != 1 {
		t.Fatalf("published = %d marked = %d", len(bus.got), len(store.marked))
	}
	if len(store.failures) != 0 || len(store.dead) != 0 {
		t.Fatalf("an ack failure changed the row: failures = %v dead = %v", store.failures, store.dead)
	}
}

func TestPinOutboxSubjectsMapToTheirMessages(t *testing.T) {
	cases := map[events.Subject]proto.Message{
		events.SubjectFamilyMemberInvited: &familyv1.MemberInvitedEvent{InvitationId: "invitation-1"},
		events.SubjectFamilyMemberJoined:  &familyv1.MemberJoinedEvent{FamilyId: "family-1", Revision: 3},
		events.SubjectFamilyMemberRemoved: &familyv1.MemberRemovedEvent{FamilyId: "family-1", Revision: 4},
	}
	if string(events.SubjectFamilyMemberInvited) != "family.member.invited" ||
		string(events.SubjectFamilyMemberJoined) != "family.member.joined" ||
		string(events.SubjectFamilyMemberRemoved) != "family.member.removed" {
		t.Fatal("a family subject changed its wire name")
	}
	for subject, event := range cases {
		store := &pinStore{rows: []db.FamilyEventOutbox{pinRow(subject, pinPayload(t, event), 0)}}
		bus := &pinPublisher{}
		pinRun(t, store, bus)
		if len(bus.got) != 1 || bus.got[0].subject != subject {
			t.Fatalf("%s: published = %+v", subject, bus.got)
		}
		if got, want := proto.MessageName(bus.got[0].msg), proto.MessageName(event); got != want {
			t.Fatalf("%s decoded as %s, want %s", subject, got, want)
		}
		if !proto.Equal(bus.got[0].msg, event) {
			t.Fatalf("%s: message = %v, want %v", subject, bus.got[0].msg, event)
		}
	}
}

func TestPinOutboxProcessesEveryClaimedRowInOrder(t *testing.T) {
	a := pinRow(events.SubjectFamilyMemberJoined, pinPayload(t, &familyv1.MemberJoinedEvent{FamilyId: "a"}), 0)
	b := pinRow(events.SubjectFamilyMemberRemoved, pinPayload(t, &familyv1.MemberRemovedEvent{FamilyId: "b"}), 0)
	b.ID = pgconv.MustUUID("22222222-2222-4222-8222-222222222222")
	store := &pinStore{rows: []db.FamilyEventOutbox{a, b}}
	bus := &pinPublisher{}
	pinRun(t, store, bus)
	if len(bus.got) != 2 || bus.got[0].id != pinRowID || bus.got[1].id != "22222222-2222-4222-8222-222222222222" {
		t.Fatalf("published = %+v", bus.got)
	}
	if len(store.claims) != 2 {
		t.Fatalf("claims = %d, want a second claim after a non-empty batch", len(store.claims))
	}
}
