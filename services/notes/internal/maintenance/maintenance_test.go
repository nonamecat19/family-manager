package maintenance

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	family = "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"
	owner  = "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d"
	day    = 24 * time.Hour
)

func TestScheduleAndLimitsMatchJava(t *testing.T) {
	checks := []struct {
		name      string
		got, want time.Duration
	}{
		{"NoteTrash.RETENTION", TrashRetention, 30 * day},
		{"NoteVersions.RETENTION", VersionRetention, 90 * day},
		{"NoteDocuments.OPERATIONS_REMEMBERED", OperationsRemembered, 90 * day},
		{"NoteChanges.REMOVALS_REMEMBERED", RemovalsRemembered, 90 * day},
		{"Attachments.UNFINISHED_KEPT", UnfinishedUploadKept, 24 * time.Hour},
		{"Attachments.UPLOAD_VALID", UploadValid, 10 * time.Minute},
		{"hourly initialDelay PT2M", HourlyInitialDelay, 2 * time.Minute},
		{"hourly fixedDelay PT1H", HourlyDelay, time.Hour},
		{"daily initialDelay PT1M", DailyInitialDelay, time.Minute},
		{"daily fixedDelay PT24H", DailyDelay, 24 * time.Hour},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", c.name, c.got, c.want)
		}
	}
	if VersionsAlwaysKept != 20 {
		t.Errorf("NoteVersions.ALWAYS_KEPT = %d, want 20", VersionsAlwaysKept)
	}
}

func TestFixedDelayWaitsAfterEachRun(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	var mu sync.Mutex
	var starts []time.Time
	done := make(chan struct{})
	go func() {
		withFixedDelay(ctx, 5*time.Millisecond, 20*time.Millisecond, func(context.Context) {
			mu.Lock()
			starts = append(starts, time.Now())
			n := len(starts)
			mu.Unlock()
			time.Sleep(20 * time.Millisecond)
			if n == 3 {
				cancel()
			}
		})
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("withFixedDelay did not stop with its context")
	}
	mu.Lock()
	defer mu.Unlock()
	for i := 1; i < len(starts); i++ {
		if gap := starts[i].Sub(starts[i-1]); gap < 40*time.Millisecond {
			t.Fatalf("run %d started %v after the previous one; a fixed delay counts from the end", i, gap)
		}
	}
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
	name := "notes_maintenance_" + hex.EncodeToString(suffix[:])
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

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

func ids(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) []int64 {
	t.Helper()
	rows, err := pool.Query(context.Background(), sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(out)
	return out
}

func note(t *testing.T, pool *pgxpool.Pool, id int64, deletedAt *time.Time, parent *int64) {
	t.Helper()
	exec(t, pool, `INSERT INTO notes (id, title, status, priority, version, created_at, updated_at, family_id,
		owner_user_id, deleted_at, parent_id) VALUES ($1, 'n', 'DEFAULT', 'DEFAULT', 0, now(), now(), $2, $3, $4, $5)`,
		id, family, owner, deletedAt, parent)
}

func jobs(pool *pgxpool.Pool, now time.Time, objects Objects) *Jobs {
	return New(Options{Pool: pool, Objects: objects, Now: func() time.Time { return now }})
}

func TestTheTrashKeepsThirtyDays(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	at := func(age time.Duration) *time.Time {
		v := now.Add(-age)
		return &v
	}
	note(t, pool, 1, nil, nil)
	note(t, pool, 2, at(29*day), nil)
	note(t, pool, 3, at(31*day), nil)
	note(t, pool, 4, at(30*day), nil)
	note(t, pool, 5, at(30*day-time.Microsecond), nil)
	parent := int64(3)
	note(t, pool, 6, nil, &parent)
	exec(t, pool, `INSERT INTO note_comments (family_id, note_id, author_user_id, body, resolved, version, created_at,
		updated_at) VALUES ($1, 3, $2, 'bye', false, 0, now(), now())`, family, owner)

	purged, err := jobs(pool, now, nil).PurgeExpired(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if purged != 2 {
		t.Fatalf("purged %d notes, want 2 (31 days and exactly 30 days)", purged)
	}
	if got := ids(t, pool, "SELECT id FROM notes"); !slices.Equal(got, []int64{1, 2, 5, 6}) {
		t.Fatalf("notes left = %v", got)
	}
	if got := ids(t, pool, "SELECT id FROM notes WHERE parent_id IS NOT NULL"); len(got) != 0 {
		t.Fatalf("the child of a purged parent still points at it: %v", got)
	}
	if got := ids(t, pool, "SELECT note_id FROM note_comments"); len(got) != 0 {
		t.Fatalf("comments of the purged note survived: %v", got)
	}
}

func TestVersionsLiveNinetyDaysButTheNewestTwentyStay(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	note(t, pool, 1, nil, nil)
	note(t, pool, 2, nil, nil)
	note(t, pool, 3, nil, nil)
	version := func(noteID int64, age time.Duration) {
		exec(t, pool, `INSERT INTO note_versions (family_id, note_id, title, blocks, created_at)
			VALUES ($1, $2, 't', '[]', $3)`, family, noteID, now.Add(-age))
	}
	for range 25 {
		version(1, 91*day)
	}
	for range 25 {
		version(2, 89*day)
	}
	for range 3 {
		version(3, 91*day)
	}
	for range 22 {
		version(3, 90*day)
	}
	oldestFirst := ids(t, pool, "SELECT id FROM note_versions WHERE note_id = 1")
	pruned, err := jobs(pool, now, nil).PruneVersions(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if pruned != 5+3 {
		t.Fatalf("pruned %d versions, want 8", pruned)
	}
	if got := ids(t, pool, "SELECT id FROM note_versions WHERE note_id = 1"); !slices.Equal(got, oldestFirst[5:]) {
		t.Fatalf("note 1 kept %v, want the newest twenty %v", got, oldestFirst[5:])
	}
	if got := ids(t, pool, "SELECT id FROM note_versions WHERE note_id = 2"); len(got) != 25 {
		t.Fatalf("note 2 kept %d versions younger than 90 days, want 25", len(got))
	}
	if got := ids(t, pool, "SELECT id FROM note_versions WHERE note_id = 3"); len(got) != 22 {
		t.Fatalf("note 3 kept %d versions, want the 22 not older than the cutoff", len(got))
	}
}

func TestOldOperationsAreForgotten(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	note(t, pool, 1, nil, nil)
	op := func(id string, age time.Duration) {
		exec(t, pool, `INSERT INTO note_ops (note_id, user_id, op_id, block_id, conflict_kind, new_block_id, created_at)
			VALUES (1, $1, $2, 'b1', 0, '', $3)`, owner, id, now.Add(-age))
	}
	op("old", 91*day)
	op("edge", 90*day)
	op("new", 89*day)
	forgotten, err := jobs(pool, now, nil).ForgetOldOperations(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if forgotten != 1 {
		t.Fatalf("forgot %d operations, want 1", forgotten)
	}
}

func TestRemovalRecordsOfGoneEntitiesAreForgotten(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	note(t, pool, 1, nil, nil)
	exec(t, pool, `INSERT INTO groups (id, title, color, version, created_at, updated_at, family_id)
		VALUES (7, 'g', 'DEFAULT', 0, now(), now(), $1)`, family)
	exec(t, pool, "DELETE FROM note_change_audience")
	exec(t, pool, "DELETE FROM note_changes")
	change := func(kind int, entity int64, position int64, age time.Duration) {
		exec(t, pool, `INSERT INTO note_changes (family_id, kind, entity_id, position, changed_at)
			VALUES ($1, $2, $3, $4, $5)`, family, kind, entity, position, now.Add(-age))
		exec(t, pool, `INSERT INTO note_change_audience (family_id, kind, entity_id, member_user_id)
			VALUES ($1, $2, $3, $4)`, family, kind, entity, owner)
	}
	change(1, 1, 1, 91*day)
	change(1, 2, 2, 91*day)
	change(1, 3, 3, 89*day)
	change(2, 7, 4, 91*day)
	change(2, 8, 5, 91*day)
	change(3, 1, 6, 91*day)
	forgotten, err := jobs(pool, now, nil).ForgetOldRemovals(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if forgotten != 3 {
		t.Fatalf("forgot %d records, want 3 (gone note 2, gone notebook 8, kind 3 checked against notebooks)",
			forgotten)
	}
	if got := ids(t, pool, "SELECT position FROM note_changes"); !slices.Equal(got, []int64{1, 3, 4}) {
		t.Fatalf("change records left = %v", got)
	}
	if got := ids(t, pool, "SELECT entity_id FROM note_change_audience ORDER BY 1"); !slices.Equal(got,
		[]int64{1, 3, 7}) {
		t.Fatalf("audience rows left = %v", got)
	}
}

func TestOutboxEventsArePrunedLikeJava(t *testing.T) {
	pool := testPool(t)
	event := func(published, created string) {
		exec(t, pool, `INSERT INTO note_event_outbox (id, subject, payload, created_at, published_at)
			VALUES (gen_random_uuid(), 'notes.note.shared', '\x00', now() - $1::interval,
			now() - $2::interval)`, created, published)
	}
	event("8 days", "8 days")
	event("6 days", "8 days")
	exec(t, pool, `INSERT INTO note_event_outbox (id, subject, payload, created_at)
		VALUES (gen_random_uuid(), 'notes.note.shared', '\x00', now() - interval '31 days'),
		       (gen_random_uuid(), 'notes.note.shared', '\x00', now() - interval '29 days')`)
	pruned, err := jobs(pool, time.Now(), nil).PruneEvents(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if pruned != 2 {
		t.Fatalf("pruned %d events, want 2 (published 8 days ago, unpublished for 31 days)", pruned)
	}
}

type fakeObjects struct {
	mu      sync.Mutex
	deleted []string
	failOn  string
	calls   atomic.Int32
}

func (f *fakeObjects) Delete(_ context.Context, key string) error {
	f.calls.Add(1)
	f.mu.Lock()
	defer f.mu.Unlock()
	if key == f.failOn {
		return errors.New("storage unavailable")
	}
	f.deleted = append(f.deleted, key)
	return nil
}

func attachment(t *testing.T, pool *pgxpool.Pool, id int64, noteID *int64, object string, upload *string,
	created time.Time, confirmed bool) {
	t.Helper()
	var confirmedAt *time.Time
	if confirmed {
		confirmedAt = &created
	}
	exec(t, pool, `INSERT INTO note_attachments (id, family_id, note_id, uploaded_by_user_id, file_name, content_type,
		size_bytes, object_key, upload_key, created_at, confirmed_at)
		VALUES ($1, $2, $3, $4, 'f.pdf', 'application/pdf', 1, $5, $6, $7, $8)`,
		id, family, noteID, owner, object, upload, created, confirmedAt)
}

func TestAttachmentsCleanUpLikeJava(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	note(t, pool, 1, nil, nil)
	one := int64(1)
	key := func(s string) *string { return &s }
	attachment(t, pool, 10, nil, "orphan", key("uploads/orphan"), now, true)
	attachment(t, pool, 11, &one, "stale", key("uploads/stale"), now.Add(-25*time.Hour), false)
	attachment(t, pool, 12, &one, "pending", key("uploads/pending"), now.Add(-23*time.Hour), false)
	attachment(t, pool, 13, &one, "done", key("uploads/done"), now.Add(-21*time.Minute), true)
	attachment(t, pool, 14, &one, "recent", key("uploads/recent"), now.Add(-19*time.Minute), true)
	attachment(t, pool, 15, &one, "kept", nil, now.Add(-48*time.Hour), true)
	attachment(t, pool, 16, nil, "bare", nil, now, false)

	if removed, err := jobs(pool, now, nil).Hourly(context.Background()); err != nil || removed != 0 {
		t.Fatalf("without a store: removed %d, err %v; Java skips the clean-up", removed, err)
	}
	if got := ids(t, pool, "SELECT id FROM note_attachments"); len(got) != 7 {
		t.Fatalf("rows touched without a store: %v", got)
	}

	objects := &fakeObjects{}
	removed, err := jobs(pool, now, objects).Hourly(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if removed != 3 {
		t.Fatalf("removed %d attachments, want 3", removed)
	}
	if got := ids(t, pool, "SELECT id FROM note_attachments"); !slices.Equal(got, []int64{12, 13, 14, 15}) {
		t.Fatalf("attachments left = %v", got)
	}
	slices.Sort(objects.deleted)
	want := []string{"bare", "orphan", "stale", "uploads/done", "uploads/orphan", "uploads/stale"}
	if !slices.Equal(objects.deleted, want) {
		t.Fatalf("deleted objects %v, want %v", objects.deleted, want)
	}
	if got := ids(t, pool, "SELECT id FROM note_attachments WHERE upload_key IS NULL"); !slices.Equal(got,
		[]int64{13, 15}) {
		t.Fatalf("upload keys cleared on %v, want 13 and 15", got)
	}
}

func TestAStorageFailureKeepsTheRow(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	attachment(t, pool, 10, nil, "orphan", nil, now, true)
	objects := &fakeObjects{failOn: "orphan"}
	if _, err := jobs(pool, now, objects).Hourly(context.Background()); err == nil {
		t.Fatal("a failed object delete was not reported")
	}
	if got := ids(t, pool, "SELECT id FROM note_attachments"); !slices.Equal(got, []int64{10}) {
		t.Fatalf("rows left = %v; the row must stay when its object could not be removed", got)
	}
}

func TestDailyRunsEveryStep(t *testing.T) {
	pool := testPool(t)
	now := time.Now().Truncate(time.Microsecond)
	old := now.Add(-31 * day)
	note(t, pool, 1, &old, nil)
	exec(t, pool, `INSERT INTO note_event_outbox (id, subject, payload, created_at)
		VALUES (gen_random_uuid(), 'notes.note.shared', '\x00', now() - interval '31 days')`)
	if err := jobs(pool, now, nil).Daily(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := ids(t, pool, "SELECT id FROM notes"); len(got) != 0 {
		t.Fatalf("notes left = %v", got)
	}
	if got := ids(t, pool, "SELECT count(*) FROM note_event_outbox"); got[0] != 0 {
		t.Fatalf("outbox rows left = %v", got)
	}
}
