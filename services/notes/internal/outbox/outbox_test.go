package outbox

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
	"github.com/nnc/family-manager/services/notes/db"
)

const (
	family = "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"
	owner  = "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d"
	other  = "1d0b2c3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e"
)

func ptr[T any](v T) *T {
	return &v
}

func javaWire(t *testing.T, name string) []byte {
	t.Helper()
	body, err := os.ReadFile("../convert/testdata/wire.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Cases []struct {
			Name   string `json:"name"`
			Binary string `json:"binary"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(body, &g); err != nil {
		t.Fatal(err)
	}
	for _, c := range g.Cases {
		if c.Name == name {
			out, err := base64.StdEncoding.DecodeString(c.Binary)
			if err != nil {
				t.Fatal(err)
			}
			return out
		}
	}
	t.Fatalf("no Java wire case %q", name)
	return nil
}

func TestSharedEventMatchesJava(t *testing.T) {
	at := time.Unix(1765280130, 123456789)
	member := db.Share{
		ID: 3, FamilyID: pgconv.MustUUID(family), NoteID: ptr[int64](7), Subject: 1,
		MemberUserID: pgconv.MustUUID(other), GrantedByUserID: pgconv.MustUUID(owner),
	}
	event := SharedEvent(member, at)
	if event.GetOccurredAt().GetNanos() != 123456000 {
		t.Fatalf("occurred_at keeps %d ns, want microseconds as Instant.now gives", event.GetOccurredAt().GetNanos())
	}
	event.OccurredAt = &timestamppb.Timestamp{Seconds: 1765280130, Nanos: 123456789}
	got, err := proto.Marshal(event)
	if err != nil {
		t.Fatal(err)
	}
	if want := javaWire(t, "shared event"); !bytes.Equal(got, want) {
		t.Fatalf("payload differs from Java:\n got %x\nwant %x", got, want)
	}

	notebook := SharedEvent(db.Share{
		ID: 4, FamilyID: pgconv.MustUUID(family), NotebookID: ptr[int64](9), Subject: 2,
		GrantedByUserID: pgconv.MustUUID(owner),
	}, at)
	if notebook.GetSubject() != notesv1.ShareSubject_SHARE_SUBJECT_FAMILY || notebook.GetNoteId() != "" ||
		notebook.GetNotebookId() != "9" || notebook.GetMemberUserId() != "" {
		t.Fatalf("notebook share event = %v", notebook)
	}
	odd := SharedEvent(db.Share{ID: 5, FamilyID: pgconv.MustUUID(family), Subject: 7}, at)
	if odd.GetSubject() != notesv1.ShareSubject_SHARE_SUBJECT_MEMBER {
		t.Fatalf("an unknown share subject maps to %v, Java maps it to MEMBER", odd.GetSubject())
	}
}

func TestCommentEventMatchesJava(t *testing.T) {
	note := db.Note{ID: 7, FamilyID: pgconv.MustUUID(family), OwnerUserID: pgconv.MustUUID(owner)}
	event := CommentEvent(note, 9, pgconv.MustUUID(other), time.Unix(1765280130, 0))
	got, err := proto.Marshal(event)
	if err != nil {
		t.Fatal(err)
	}
	if want := javaWire(t, "comment event"); !bytes.Equal(got, want) {
		t.Fatalf("payload differs from Java:\n got %x\nwant %x", got, want)
	}
	orphan := CommentEvent(db.Note{ID: 7, FamilyID: pgconv.MustUUID(family)}, 9, pgconv.MustUUID(other), time.Now())
	if orphan.GetNoteOwnerUserId() != "" {
		t.Fatalf("note_owner_user_id = %q for a note without an owner", orphan.GetNoteOwnerUserId())
	}
}

func TestDecodeKeepsJavaPayloadBytes(t *testing.T) {
	for name, subject := range map[string]events.Subject{"shared event": SubjectNoteShared,
		"comment event": SubjectCommentAdded} {
		payload := javaWire(t, name)
		msg, err := Decode(subject, payload)
		if err != nil {
			t.Fatal(err)
		}
		again, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(again, payload) {
			t.Fatalf("%s: re-marshalled payload differs from the stored Java bytes", name)
		}
	}
	if _, err := Decode("notes.note.created", nil); err == nil {
		t.Fatal("an unsupported subject decoded")
	}
	if _, err := Decode(SubjectNoteShared, []byte{0xff}); err == nil {
		t.Fatal("a corrupt payload decoded")
	}
}

func TestRetryDelayMatchesJava(t *testing.T) {
	for attempts := int32(0); attempts < 15; attempts++ {
		want := min(int64(300), int64(1)<<min(attempts, 9))
		if got := RetryDelay(attempts); got != time.Duration(want)*time.Second {
			t.Errorf("RetryDelay(%d) = %v, want %ds", attempts, got, want)
		}
	}
	if Batch != 50 || Interval != time.Second {
		t.Fatalf("batch %d interval %v, Java claims 50 every PT1S", Batch, Interval)
	}
}

type sent struct {
	subject events.Subject
	id      string
	payload []byte
}

type fakeBus struct {
	mu        sync.Mutex
	sent      []sent
	failOn    int
	ensureErr error
	ensured   int
}

func (f *fakeBus) EnsureStream(_ context.Context, domain string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ensured++
	if domain != "notes" {
		return errors.New("wrong domain " + domain)
	}
	return f.ensureErr
}

func (f *fakeBus) PublishWithID(_ context.Context, subject events.Subject, id string, msg proto.Message) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failOn > 0 && len(f.sent)+1 == f.failOn {
		f.failOn = 0
		return errors.New("broker said no")
	}
	payload, err := proto.Marshal(msg)
	if err != nil {
		return err
	}
	f.sent = append(f.sent, sent{subject: subject, id: id, payload: payload})
	return nil
}

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		t.Skip("NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	conn, err := pgx.Connect(ctx, admin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close(context.Background()) })
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_outbox_" + hex.EncodeToString(suffix[:])
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		_, _ = conn.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	schema, err := os.ReadFile("../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatal(err)
	}
	return pool
}

func enqueue(t *testing.T, pool *pgxpool.Pool, n int) {
	t.Helper()
	ctx := context.Background()
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		for i := range n {
			var err error
			if i%2 == 0 {
				err = Shared(ctx, q, db.Share{
					ID: int64(i + 1), FamilyID: pgconv.MustUUID(family), NoteID: ptr(int64(100 + i)), Subject: 1,
					MemberUserID: pgconv.MustUUID(other), GrantedByUserID: pgconv.MustUUID(owner),
				}, time.Now())
			} else {
				err = Commented(ctx, q, db.Note{
					ID: int64(100 + i), FamilyID: pgconv.MustUUID(family), OwnerUserID: pgconv.MustUUID(owner),
				}, int64(i), pgconv.MustUUID(other), time.Now())
			}
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "SELECT pg_sleep(0.002)"); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

type row struct {
	id          pgtype.UUID
	subject     string
	payload     []byte
	attempts    int32
	lastError   *string
	published   bool
	availableIn float64
}

func rows(t *testing.T, pool *pgxpool.Pool) []row {
	t.Helper()
	result, err := pool.Query(context.Background(), `SELECT id, subject, payload, attempts, last_error,
		published_at IS NOT NULL, EXTRACT(EPOCH FROM available_at - now())::float8
		FROM note_event_outbox ORDER BY created_at, id`)
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(result, func(r pgx.CollectableRow) (row, error) {
		var x row
		err := r.Scan(&x.id, &x.subject, &x.payload, &x.attempts, &x.lastError, &x.published, &x.availableIn)
		return x, err
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestRelayPublishesEachEventOnceWithItsRowID(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 2)
	bus := &fakeBus{}
	relay := NewRelay(pool, bus, nil)
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)
	if len(bus.sent) != 2 || len(stored) != 2 || bus.ensured != 1 {
		t.Fatalf("sent %d of %d rows, ensured the stream %d times", len(bus.sent), len(stored), bus.ensured)
	}
	for i, r := range stored {
		s := bus.sent[i]
		if !r.published || r.lastError != nil || s.id != pgconv.UUIDString(r.id) || string(s.subject) != r.subject ||
			!bytes.Equal(s.payload, r.payload) {
			t.Fatalf("row %d: %+v published as %+v", i, r, s)
		}
	}
	if bus.sent[0].subject == bus.sent[1].subject {
		t.Fatalf("subjects %s, %s", bus.sent[0].subject, bus.sent[1].subject)
	}
}

func TestAFailedPublishStopsTheBatchAndBacksOff(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 3)
	bus := &fakeBus{failOn: 2}
	relay := NewRelay(pool, bus, nil)
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)
	if !stored[0].published || stored[1].published || stored[2].published {
		t.Fatalf("published %v %v %v, want only the first", stored[0].published, stored[1].published,
			stored[2].published)
	}
	if stored[1].attempts != 1 || stored[1].lastError == nil || *stored[1].lastError != "broker said no" ||
		stored[1].availableIn < 0.5 || stored[1].availableIn > 1.5 {
		t.Fatalf("failed row = %+v, want attempts 1 and a 1 s delay", stored[1])
	}
	if stored[2].attempts != 0 || stored[2].availableIn > 0 {
		t.Fatalf("the row after the failure was touched: %+v", stored[2])
	}
	if _, err := pool.Exec(context.Background(), `UPDATE note_event_outbox SET attempts = 4, available_at = now()
		WHERE id = $1`, stored[1].id); err != nil {
		t.Fatal(err)
	}
	bus.failOn = len(bus.sent) + 1
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	again := rows(t, pool)
	if again[1].attempts != 5 || again[1].availableIn < 15 || again[1].availableIn > 17 {
		t.Fatalf("retried row = %+v, want attempts 5 and a 16 s delay", again[1])
	}
}

func TestAnUnreachableBrokerLeavesEventsWaiting(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 2)
	bus := &fakeBus{ensureErr: errors.New("nats: no servers available for connection")}
	relay := NewRelay(pool, bus, nil)
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)
	if stored[0].published || stored[0].attempts != 1 || stored[1].attempts != 0 || len(bus.sent) != 0 {
		t.Fatalf("rows after an unreachable broker: %+v", stored)
	}
	bus.ensureErr = nil
	if _, err := pool.Exec(context.Background(), "UPDATE note_event_outbox SET available_at = now()"); err != nil {
		t.Fatal(err)
	}
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(bus.sent) != 2 {
		t.Fatalf("sent %d after the broker came back", len(bus.sent))
	}
	ensured := bus.ensured
	enqueue(t, pool, 1)
	bus.failOn = len(bus.sent) + 1
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), "UPDATE note_event_outbox SET available_at = now()"); err != nil {
		t.Fatal(err)
	}
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if bus.ensured != ensured+1 || len(bus.sent) != 3 {
		t.Fatalf("after a failed publish the stream was ensured %d more times and %d events sent; Java re-ensures "+
			"the stream after reconnecting", bus.ensured-ensured, len(bus.sent))
	}
}

func TestClaimSkipsWaitingAndLockedRows(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 3)
	stored := rows(t, pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "UPDATE note_event_outbox SET available_at = now() + interval '1 hour' WHERE id = $1",
		stored[0].id); err != nil {
		t.Fatal(err)
	}
	lock, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Rollback(ctx) }()
	if _, err := lock.Exec(ctx, "SELECT 1 FROM note_event_outbox WHERE id = $1 FOR UPDATE", stored[1].id); err != nil {
		t.Fatal(err)
	}
	bus := &fakeBus{}
	if err := NewRelay(pool, bus, nil).PublishPending(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bus.sent) != 1 || bus.sent[0].id != pgconv.UUIDString(stored[2].id) {
		t.Fatalf("sent %+v, want only the third row", bus.sent)
	}
}

func TestAnUnsupportedRowIsRetriedNotDropped(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `INSERT INTO note_event_outbox (id, subject, payload)
		VALUES (gen_random_uuid(), 'notes.note.created', '\x00')`); err != nil {
		t.Fatal(err)
	}
	bus := &fakeBus{}
	if err := NewRelay(pool, bus, nil).PublishPending(ctx); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)
	if len(stored) != 1 || stored[0].published || stored[0].attempts != 1 || len(bus.sent) != 0 {
		t.Fatalf("unsupported row = %+v", stored)
	}
	seconds, err := NewRelay(pool, bus, nil).OldestUnpublishedSeconds(ctx)
	if err != nil || seconds < 0 {
		t.Fatalf("oldest unpublished = %v %v", seconds, err)
	}
}

func TestRunStopsWithTheContext(t *testing.T) {
	pool := testPool(t)
	enqueue(t, pool, 1)
	bus := &fakeBus{}
	relay := NewRelay(pool, bus, nil)
	relay.interval = 10 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		relay.Run(ctx)
		close(done)
	}()
	deadline := time.Now().Add(5 * time.Second)
	for {
		bus.mu.Lock()
		n := len(bus.sent)
		bus.mu.Unlock()
		if n == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("Run did not publish the pending event")
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not stop")
	}
}

func mustConnect(t *testing.T, natsURL string) *nats.Conn {
	t.Helper()
	conn, err := nats.Connect(natsURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(conn.Close)
	return conn
}

func TestRelayPublishesToJetStreamLikeJava(t *testing.T) {
	natsURL := os.Getenv("NATS_TEST_URL")
	if natsURL == "" {
		t.Skip("NATS_TEST_URL is not set")
	}
	pool := testPool(t)
	enqueue(t, pool, 2)
	bus, err := events.Connect(events.Config{URL: natsURL, Name: "notes-outbox-test"})
	if err != nil {
		t.Fatal(err)
	}
	defer bus.Close()
	relay := NewRelay(pool, bus, nil)
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	stored := rows(t, pool)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	js, err := jetstream.New(mustConnect(t, natsURL))
	if err != nil {
		t.Fatal(err)
	}
	stream, err := js.Stream(ctx, "NOTES")
	if err != nil {
		t.Fatal(err)
	}
	info, err := stream.Info(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg := info.Config
	if len(cfg.Subjects) != 1 || cfg.Subjects[0] != "notes.>" || cfg.Duplicates != 2*time.Hour ||
		cfg.MaxAge != 30*24*time.Hour || cfg.Storage != jetstream.FileStorage || cfg.Retention != jetstream.LimitsPolicy {
		t.Fatalf("stream config = %+v, Java creates NOTES on notes.> with 30 d limits, file storage and a 2 h window",
			cfg)
	}
	for _, r := range stored {
		if !r.published {
			t.Fatalf("row %s not published", pgconv.UUIDString(r.id))
		}
		msg, err := stream.GetLastMsgForSubject(ctx, r.subject)
		if err != nil {
			t.Fatal(err)
		}
		if got := msg.Header.Get("Nats-Msg-Id"); got != pgconv.UUIDString(r.id) {
			t.Fatalf("Nats-Msg-Id = %q, want the row id %s", got, pgconv.UUIDString(r.id))
		}
		if !bytes.Equal(msg.Data, r.payload) {
			t.Fatalf("%s: published bytes differ from the stored payload", r.subject)
		}
	}
	before := info.State.Msgs
	if _, err := pool.Exec(context.Background(),
		"UPDATE note_event_outbox SET published_at = NULL, available_at = now()"); err != nil {
		t.Fatal(err)
	}
	if err := relay.PublishPending(context.Background()); err != nil {
		t.Fatal(err)
	}
	after, err := stream.Info(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if after.State.Msgs != before {
		t.Fatalf("republishing the same rows added %d messages; the 2 h window should drop them",
			after.State.Msgs-before)
	}
}
