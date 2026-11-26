package journal

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

var (
	family = pgconv.MustUUID("22222222-2222-2222-2222-222222222222")
	owner  = pgconv.MustUUID("11111111-1111-1111-1111-111111111111")
	other  = pgconv.MustUUID("33333333-3333-3333-3333-333333333333")
	third  = pgconv.MustUUID("44444444-4444-4444-4444-444444444444")
)

func javaPreview(raw string) string {
	text := strings.ReplaceAll(raw, "\n", " ")
	text = strings.TrimFunc(text, func(r rune) bool { return r <= ' ' })
	if utf8.RuneCountInString(text) <= 120 {
		return text
	}
	return string([]rune(text)[:119]) + "…"
}

func todo(id, text string, checked bool) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: text, Checked: checked}
}

func paragraph(id, text string) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text}
}

func blocks(b ...*notesv1.Block) []*notesv1.Block { return b }

func TestTickingOneTaskIsItsOwnLine(t *testing.T) {
	edit := ClassifyEdit("Groceries", blocks(todo("a", "Buy milk", false), todo("b", "Eggs", false)),
		"Groceries", blocks(todo("a", "Buy milk", true), todo("b", "Eggs", false)), javaPreview)
	if edit.Kind != notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED || edit.Detail != "Buy milk" {
		t.Fatalf("got %+v", edit)
	}
}

func TestUntickingOneTaskIsItsOwnLine(t *testing.T) {
	edit := ClassifyEdit("Groceries", blocks(todo("a", "Buy milk", true)),
		"Groceries", blocks(todo("a", "Buy milk", false)), javaPreview)
	if edit.Kind != notesv1.ActivityKind_ACTIVITY_KIND_TASK_UNCHECKED || edit.Detail != "Buy milk" {
		t.Fatalf("got %+v", edit)
	}
}

func TestTickingTwoTasksAtOnceIsAnEdit(t *testing.T) {
	edit := ClassifyEdit("Groceries", blocks(todo("a", "Buy milk", false), todo("b", "Eggs", false)),
		"Groceries", blocks(todo("a", "Buy milk", true), todo("b", "Eggs", true)), javaPreview)
	if edit != (Edit{Kind: notesv1.ActivityKind_ACTIVITY_KIND_EDITED}) {
		t.Fatalf("got %+v", edit)
	}
}

func TestATickAlongsideATextChangeIsAnEdit(t *testing.T) {
	edit := ClassifyEdit("Groceries", blocks(todo("a", "Buy milk", false)),
		"Groceries", blocks(todo("a", "Buy oat milk", true)), javaPreview)
	if edit.Kind != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("got %+v", edit)
	}
}

func TestRenamingOrAddingABlockIsAnEdit(t *testing.T) {
	b := blocks(paragraph("a", "hello"))
	if got := ClassifyEdit("Old", b, "New", b, javaPreview).Kind; got != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("rename: %v", got)
	}
	if got := ClassifyEdit("Same", b, "Same", blocks(paragraph("a", "hello"), paragraph("b", "x")), javaPreview).Kind; got != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("added block: %v", got)
	}
}

func TestSavingUnchangedContentIsAnEdit(t *testing.T) {
	b := blocks(paragraph("a", "hello"))
	if got := ClassifyEdit("Same", b, "Same", b, javaPreview).Kind; got != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("got %v", got)
	}
}

func TestTickingAParagraphIsAnEdit(t *testing.T) {
	before := paragraph("a", "x")
	after := paragraph("a", "x")
	after.Checked = true
	if got := ClassifyEdit("T", blocks(before), "T", blocks(after), javaPreview).Kind; got != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("got %v", got)
	}
}

func TestOnlyContentFieldsDecideSameness(t *testing.T) {
	before := todo("a", "milk", false)
	after := todo("a", "milk", true)
	after.Revision = 7
	after.TaskId = "6c2b0f5e-1d1a-4c55-9b0a-0d6b7a1c2e3f"
	after.ConflictOfBlockId = "z"
	after.Formatting = &notesv1.Formatting{}
	if got := ClassifyEdit("T", blocks(before), "T", blocks(after), javaPreview); got.Kind != notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED {
		t.Fatalf("revision, task id, conflict fields and an empty formatting must not count: %+v", got)
	}
	marked := todo("a", "milk", true)
	marked.Formatting = &notesv1.Formatting{Marks: []*notesv1.Mark{{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 0, End: 1}}}
	if got := ClassifyEdit("T", blocks(before), "T", blocks(marked), javaPreview); got.Kind != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("a formatting change is an edit: %+v", got)
	}
}

func TestUnknownBlockTypesCompareAsOneUnrecognizedType(t *testing.T) {
	before := &notesv1.Block{Id: "a", Type: notesv1.BlockType(90), Text: "x"}
	after := &notesv1.Block{Id: "a", Type: notesv1.BlockType(91), Text: "x", Checked: true}
	if got := ClassifyEdit("T", blocks(before), "T", blocks(after), javaPreview); got.Kind != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("got %+v", got)
	}
	unknownTodo := &notesv1.Block{Id: "a", Type: notesv1.BlockType(90), Text: "x"}
	again := &notesv1.Block{Id: "a", Type: notesv1.BlockType(91), Text: "y"}
	if got := ClassifyEdit("T", blocks(unknownTodo), "T", blocks(again), javaPreview); got.Kind != notesv1.ActivityKind_ACTIVITY_KIND_EDITED {
		t.Fatalf("got %+v", got)
	}
}

func TestRecordWritesOneActivityRowAndListsNewestFirst(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	at := time.Date(2026, 12, 9, 10, 0, 0, 123456789, time.UTC)
	first, err := Record(ctx, pool, family, note, owner, notesv1.ActivityKind_ACTIVITY_KIND_CREATED, "", at)
	if err != nil {
		t.Fatal(err)
	}
	if first.Version != 0 || first.Kind != 1 || first.Detail != "" || !first.CreatedAt.Time.Equal(first.UpdatedAt.Time) {
		t.Fatalf("created row: %+v", first)
	}
	if !first.CreatedAt.Time.Equal(at.Truncate(time.Microsecond)) {
		t.Fatalf("created_at %v, want %v", first.CreatedAt.Time, at)
	}
	second, err := Record(ctx, pool, family, note, other, notesv1.ActivityKind_ACTIVITY_KIND_SHARED, "x", at)
	if err != nil {
		t.Fatal(err)
	}
	third, err := Record(ctx, pool, family, note, owner, notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED, "milk", at.Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	rows, err := ForNote(ctx, pool, family, note, 10)
	if err != nil {
		t.Fatal(err)
	}
	var ids []int64
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	if !slices.Equal(ids, []int64{second.ID, first.ID, third.ID}) {
		t.Fatalf("order %v, want created_at desc then id desc", ids)
	}
	limited, err := ForNote(ctx, pool, family, note, 1)
	if err != nil || len(limited) != 1 || limited[0].ID != second.ID {
		t.Fatalf("limit: %v %v", limited, err)
	}
	elsewhere, err := ForNote(ctx, pool, pgconv.MustUUID("99999999-9999-9999-9999-999999999999"), note, 10)
	if err != nil || len(elsewhere) != 0 {
		t.Fatalf("another family: %v %v", elsewhere, err)
	}
	if _, err := Record(ctx, pool, family, note, pgtype.UUID{}, notesv1.ActivityKind_ACTIVITY_KIND_EDITED, "", at); !errors.Is(err, ErrNoActor) {
		t.Fatalf("no actor: %v", err)
	}
}

func TestTheFirstSyncReturnsEverythingVisibleAndLaterOnesOnlyWhatChanged(t *testing.T) {
	ctx, pool := database(t)
	notebook := insertNotebook(ctx, t, pool, owner)
	first := insertNote(ctx, t, pool, owner)
	second := insertNote(ctx, t, pool, owner)
	third := insertNote(ctx, t, pool, owner)

	latest := mustLatest(ctx, t, pool)
	initial := since(ctx, t, pool, owner, 0, latest)
	if !slices.Equal(ids(initial, true), []int64{first, second, third}) || !slices.Contains(ids(initial, false), notebook) {
		t.Fatalf("initial sync: %+v", initial)
	}
	cursor := initial[len(initial)-1].Position
	if quiet := since(ctx, t, pool, owner, cursor, cursor); len(quiet) != 0 {
		t.Fatalf("quiet sync: %+v", quiet)
	}
	exec(ctx, t, pool, `INSERT INTO note_stars (note_id, user_id) VALUES ($1, $2)`, second, owner)
	exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, third)
	later := since(ctx, t, pool, owner, cursor, cursor)
	if !slices.Equal(ids(later, true), []int64{second, third}) {
		t.Fatalf("later sync: %+v", later)
	}
	if got := mustLatest(ctx, t, pool); got != later[len(later)-1].Position {
		t.Fatalf("latest %d, last position %d", got, later[len(later)-1].Position)
	}
}

func TestAnotherMembersPrivateNotesNeverShowUpNotEvenAsRemovals(t *testing.T) {
	ctx, pool := database(t)
	insertNote(ctx, t, pool, owner)
	insertNotebook(ctx, t, pool, owner)
	binned := insertNote(ctx, t, pool, owner)
	exec(ctx, t, pool, `UPDATE notes SET deleted_at = now() WHERE id = $1`, binned)

	if got := since(ctx, t, pool, other, 0, mustLatest(ctx, t, pool)); len(got) != 0 {
		t.Fatalf("other member sees %+v", got)
	}
}

func TestAFirstSyncDoesNotNameWhatWasWithdrawnBeforeIt(t *testing.T) {
	ctx, pool := database(t)
	once := insertNote(ctx, t, pool, owner)
	share := insertShare(ctx, t, pool, once, pgtype.UUID{})
	exec(ctx, t, pool, `DELETE FROM shares WHERE id = $1`, share)

	latest := mustLatest(ctx, t, pool)
	if got := since(ctx, t, pool, third, 0, latest); len(got) != 0 {
		t.Fatalf("newcomer sees %+v", got)
	}
}

func TestLosingANoteShareRemovesItOnceAndHidesLaterChanges(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	share := insertShare(ctx, t, pool, note, other)
	latest := mustLatest(ctx, t, pool)
	seen := since(ctx, t, pool, other, 0, latest)
	if !slices.Equal(ids(seen, true), []int64{note}) {
		t.Fatalf("shared: %+v", seen)
	}
	cursor := seen[len(seen)-1].Position

	exec(ctx, t, pool, `DELETE FROM shares WHERE id = $1`, share)
	exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, note)
	revoked := since(ctx, t, pool, other, cursor, cursor)
	if !slices.Equal(ids(revoked, true), []int64{note}) {
		t.Fatalf("the revocation must reach the former member once: %+v", revoked)
	}
	if again := since(ctx, t, pool, other, cursor, cursor); !slices.Equal(ids(again, true), []int64{note}) {
		t.Fatalf("a retried sync must see it again: %+v", again)
	}
	caughtUp := revoked[len(revoked)-1].Position

	exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, note)
	if after := since(ctx, t, pool, other, caughtUp, caughtUp); len(after) != 0 {
		t.Fatalf("later changes must stay hidden: %+v", after)
	}
}

func TestARevocationIsStillDeliveredWhenTheNoteMovesBehindLaterPages(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	share := insertShare(ctx, t, pool, note, other)
	cursor := mustLatest(ctx, t, pool)

	var others []int64
	for range 3 {
		n := insertNote(ctx, t, pool, owner)
		insertShare(ctx, t, pool, n, other)
		others = append(others, n)
	}
	exec(ctx, t, pool, `DELETE FROM shares WHERE id = $1`, share)
	for _, n := range others {
		exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, n)
	}
	exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, note)

	first, err := Since(ctx, pool, family, other, cursor, cursor, 4)
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 4 || slices.Contains(ids(first[:3], true), note) {
		t.Fatalf("first page: %+v", first)
	}
	rest, err := Since(ctx, pool, family, other, first[2].Position, cursor, 10)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(ids(rest, true), note) {
		t.Fatalf("the revoked note must still arrive on a later page: %+v", rest)
	}
}

func TestAWriteThatCommitsLateIsNotSkipped(t *testing.T) {
	ctx, pool := database(t)
	slow := insertNote(ctx, t, pool, owner)
	fast := insertNote(ctx, t, pool, owner)
	cursor := mustLatest(ctx, t, pool)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `UPDATE notes SET title = title || '.' WHERE id = $1`, slow); err != nil {
		t.Fatal(err)
	}
	exec(ctx, t, pool, `UPDATE notes SET title = title || '.' WHERE id = $1`, fast)
	during := since(ctx, t, pool, owner, cursor, cursor)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(ids(during, true), []int64{fast}) {
		t.Fatalf("during: %+v", during)
	}
	next := during[len(during)-1].Position
	if later := since(ctx, t, pool, owner, next, next); !slices.Equal(ids(later, true), []int64{slow}) {
		t.Fatalf("the late commit must come after the cursor: %+v", later)
	}
}

func TestOwnerlessChangesReachEveryoneAndANilUserSeesOnlyThose(t *testing.T) {
	ctx, pool := database(t)
	shared := insertNote(ctx, t, pool, pgtype.UUID{})
	private := insertNote(ctx, t, pool, owner)
	familyShared := insertNote(ctx, t, pool, owner)
	insertShare(ctx, t, pool, familyShared, pgtype.UUID{})
	latest := mustLatest(ctx, t, pool)
	got := since(ctx, t, pool, pgtype.UUID{}, 0, latest)
	if !slices.Equal(ids(got, true), []int64{shared, familyShared}) || slices.Contains(ids(got, true), private) {
		t.Fatalf("nil user: %+v", got)
	}
	if mine := since(ctx, t, pool, third, 0, latest); !slices.Equal(ids(mine, true), []int64{shared, familyShared}) {
		t.Fatalf("third member: %+v", mine)
	}
}

func TestLatestIsZeroForAFamilyWithNoChanges(t *testing.T) {
	ctx, pool := database(t)
	got, err := Latest(ctx, pool, pgconv.MustUUID("99999999-9999-9999-9999-999999999999"))
	if err != nil || got != 0 {
		t.Fatalf("got %d %v", got, err)
	}
}

func TestRecordsOfPurgedNotesAreForgottenAfterNinetyDays(t *testing.T) {
	ctx, pool := database(t)
	gone := insertNote(ctx, t, pool, owner)
	kept := insertNote(ctx, t, pool, owner)
	insertShare(ctx, t, pool, gone, other)
	exec(ctx, t, pool, `DELETE FROM notes WHERE id = $1`, gone)

	if _, err := ForgetOldRemovals(ctx, pool, time.Now()); err != nil {
		t.Fatal(err)
	}
	if n := records(ctx, t, pool, gone); n != 1 {
		t.Fatalf("a fresh removal must be kept, got %d", n)
	}
	exec(ctx, t, pool, `UPDATE note_changes SET changed_at = now() - INTERVAL '91 days' WHERE family_id = $1`, family)
	forgotten, err := ForgetOldRemovals(ctx, pool, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if forgotten != 1 || records(ctx, t, pool, gone) != 0 || records(ctx, t, pool, kept) != 1 {
		t.Fatalf("forgotten %d, gone %d, kept %d", forgotten, records(ctx, t, pool, gone), records(ctx, t, pool, kept))
	}
	var audience int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM note_change_audience WHERE entity_id = $1`, gone).Scan(&audience); err != nil {
		t.Fatal(err)
	}
	if audience != 0 {
		t.Fatalf("the orphaned audience must go too, %d left", audience)
	}
}

func records(ctx context.Context, t *testing.T, pool *pgxpool.Pool, note int64) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM note_changes WHERE family_id = $1 AND kind = 1 AND entity_id = $2`,
		family, note).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func ids(changes []Change, notes bool) []int64 {
	var out []int64
	for _, c := range changes {
		if c.Note == notes {
			out = append(out, c.ID)
		}
	}
	return out
}

func since(ctx context.Context, t *testing.T, pool *pgxpool.Pool, user pgtype.UUID, after, caughtUp int64) []Change {
	t.Helper()
	got, err := Since(ctx, pool, family, user, after, caughtUp, 100)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func mustLatest(ctx context.Context, t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	got, err := Latest(ctx, pool, family)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func exec(ctx context.Context, t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(ctx, sql, args...); err != nil {
		t.Fatal(err)
	}
}

func insertNotebook(ctx context.Context, t *testing.T, pool *pgxpool.Pool, o pgtype.UUID) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO groups (title, color, version, created_at, updated_at, family_id,
		owner_user_id) VALUES ('book', 'blue', 0, now(), now(), $1, $2) RETURNING id`, family, o).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func insertNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool, o pgtype.UUID) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO notes (title, status, priority, version, created_at, updated_at,
		family_id, owner_user_id) VALUES ('n', 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2) RETURNING id`,
		family, o).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func insertShare(ctx context.Context, t *testing.T, pool *pgxpool.Pool, note int64, to pgtype.UUID) int64 {
	t.Helper()
	subject := 2
	if to.Valid {
		subject = 1
	}
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO shares (family_id, note_id, subject, member_user_id, permission,
		granted_by_user_id, version, created_at, updated_at) VALUES ($1, $2, $3, $4, 1, $5, 0, now(), now())
		RETURNING id`, family, note, subject, to, owner).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func database(t *testing.T) (context.Context, *pgxpool.Pool) {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		t.Skip("NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	conn, err := pgx.Connect(ctx, admin)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.WithoutCancel(ctx)) })
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_journal_" + hex.EncodeToString(suffix[:])
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create scratch database: %v", err)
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
		drop, stop := context.WithTimeout(context.Background(), 30*time.Second)
		defer stop()
		_, _ = conn.Exec(drop, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	schema, err := os.ReadFile("../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	return ctx, pool
}
