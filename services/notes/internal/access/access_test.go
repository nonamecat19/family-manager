package access

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/url"
	"os"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/notes/db"
)

var (
	family   = pgconv.MustUUID("22222222-2222-2222-2222-222222222222")
	owner    = pgconv.MustUUID("11111111-1111-1111-1111-111111111111")
	member   = pgconv.MustUUID("33333333-3333-3333-3333-333333333333")
	stranger = pgconv.MustUUID("55555555-5555-5555-5555-555555555555")
	nobody   = pgtype.UUID{}
)

func note(o pgtype.UUID, nb *Notebook) Note {
	return Note{ID: 1, Owner: o, Notebook: nb}
}

func notebook(o pgtype.UUID) *Notebook {
	return &Notebook{ID: 1, Owner: o}
}

func id(v int64) *int64 { return &v }

func toMember(permission int16) db.Share {
	return db.Share{FamilyID: family, NoteID: id(1), Subject: SubjectMember, MemberUserID: member, Permission: permission, GrantedByUserID: owner}
}

func toFamily(permission int16) db.Share {
	return db.Share{FamilyID: family, NotebookID: id(1), Subject: SubjectFamily, Permission: permission, GrantedByUserID: owner}
}

func TestTheOwnerSeesEditsAndManagesAnUnsharedNote(t *testing.T) {
	got := EvaluateNote(note(owner, nil), owner, nil, nil)
	want := NoteAccess{Visible: true, CanEdit: true, CanManage: true}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestAnUnsharedNoteIsHiddenFromEveryoneElse(t *testing.T) {
	if got := EvaluateNote(note(owner, nil), member, nil, nil); !reflect.DeepEqual(got, NoteAccess{}) {
		t.Fatalf("member: %+v", got)
	}
	if got := EvaluateNote(note(owner, nil), nobody, nil, nil); !reflect.DeepEqual(got, NoteAccess{}) {
		t.Fatalf("no user: %+v", got)
	}
}

func TestAMemberShareReachesOnlyThatMemberWithItsPermission(t *testing.T) {
	view := []db.Share{toMember(PermissionView)}
	edit := []db.Share{toMember(PermissionEdit)}

	viewing := EvaluateNote(note(owner, nil), member, view, nil)
	if !viewing.Visible || viewing.CanEdit || viewing.CanManage || !viewing.Shared {
		t.Fatalf("viewing: %+v", viewing)
	}
	if !EvaluateNote(note(owner, nil), member, edit, nil).CanEdit {
		t.Fatal("an edit share must allow editing")
	}
	if EvaluateNote(note(owner, nil), stranger, edit, nil).Visible {
		t.Fatal("a member share must not reach a stranger")
	}
}

func TestANotebookShareCountsOnlyWhenTheNotebookBelongsToTheNotesOwner(t *testing.T) {
	familyShares := []db.Share{toFamily(PermissionEdit)}

	ownersNote := EvaluateNote(note(owner, notebook(owner)), stranger, nil, familyShares)
	if !ownersNote.Visible || !ownersNote.CanEdit || len(ownersNote.Shares) != 0 {
		t.Fatalf("owner's note: %+v", ownersNote)
	}
	parked := EvaluateNote(note(member, notebook(owner)), stranger, nil, familyShares)
	if !reflect.DeepEqual(parked, NoteAccess{}) {
		t.Fatalf("parked note: %+v", parked)
	}
	if EvaluateNote(note(member, notebook(owner)), member, nil, familyShares).Shared {
		t.Fatal("a parked note is not shared through someone else's notebook")
	}
}

func TestANoteWithNoOwnerBelongsToTheWholeFamily(t *testing.T) {
	got := EvaluateNote(note(nobody, nil), stranger, nil, nil)
	if !got.Visible || !got.CanEdit || !got.CanManage || got.Shared {
		t.Fatalf("got %+v", got)
	}
	direct := []db.Share{toMember(PermissionView)}
	got = EvaluateNote(note(nobody, nil), stranger, direct, nil)
	if got.Shared || len(got.Shares) != 1 {
		t.Fatalf("an ownerless note keeps its direct shares but is not marked shared: %+v", got)
	}
}

func TestNotebookAccessFollowsOwnershipAndShares(t *testing.T) {
	cases := []struct {
		name   string
		book   *Notebook
		user   pgtype.UUID
		shares []db.Share
		want   NotebookAccess
	}{
		{"owner", notebook(owner), owner, nil, NotebookAccess{true, true, true}},
		{"no owner", notebook(nobody), stranger, nil, NotebookAccess{true, true, true}},
		{"no owner, no user", notebook(nobody), nobody, nil, NotebookAccess{true, true, true}},
		{"stranger", notebook(owner), stranger, nil, NotebookAccess{}},
		{"family view", notebook(owner), stranger, []db.Share{toFamily(PermissionView)}, NotebookAccess{true, false, false}},
		{"family edit", notebook(owner), stranger, []db.Share{toFamily(PermissionEdit)}, NotebookAccess{true, true, false}},
		{"no user, family view", notebook(owner), nobody, []db.Share{toFamily(PermissionView)}, NotebookAccess{true, false, false}},
	}
	for _, c := range cases {
		if got := EvaluateNotebook(*c.book, c.user, c.shares); got != c.want {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestTheFamilyShareOfAHomeNotebookReachesNotesOfEveryOwnerButAMemberShareDoesNot(t *testing.T) {
	home := &Notebook{ID: 1, Owner: owner, Home: true}
	if !EvaluateNote(note(member, home), stranger, nil, []db.Share{toFamily(PermissionEdit)}).CanEdit {
		t.Fatal("the family share of Home must reach every owner's notes")
	}
	memberShare := db.Share{FamilyID: family, NotebookID: id(1), Subject: SubjectMember, MemberUserID: stranger, Permission: PermissionEdit, GrantedByUserID: owner}
	if got := EvaluateNote(note(member, home), stranger, nil, []db.Share{memberShare}); !reflect.DeepEqual(got, NoteAccess{}) {
		t.Fatalf("a member share of Home must not reach other owners' notes: %+v", got)
	}
}

func TestAMemberShareNeverReachesACallerWithNoUserID(t *testing.T) {
	ownerless := db.Share{Subject: SubjectMember, MemberUserID: nobody, Permission: PermissionEdit}
	if Reaches(ownerless, nobody) {
		t.Fatal("a missing user id must not match a missing member id")
	}
}

func TestLoadNotesGroupsSharesPerNoteAndNotebook(t *testing.T) {
	ctx, pool := database(t)
	book := insertNotebook(ctx, t, pool, owner, false)
	inBook := insertNote(ctx, t, pool, owner, &book, false)
	direct := insertNote(ctx, t, pool, owner, nil, false)
	plain := insertNote(ctx, t, pool, owner, nil, false)
	first := insertShare(ctx, t, pool, &direct, nil, member, PermissionView, time.Unix(2000, 0))
	second := insertShare(ctx, t, pool, &direct, nil, nobody, PermissionEdit, time.Unix(1000, 0))
	insertShare(ctx, t, pool, nil, &book, member, PermissionEdit, time.Unix(1500, 0))
	other := pgconv.MustUUID("99999999-9999-9999-9999-999999999999")
	if _, err := pool.Exec(ctx, `INSERT INTO shares (family_id, note_id, subject, member_user_id, permission,
		granted_by_user_id, version, created_at, updated_at) VALUES ($1, $2, 1, $3, 2, $4, 0, now(), now())`,
		other, plain, stranger, owner); err != nil {
		t.Fatal(err)
	}

	notes := []Note{
		{ID: inBook, Owner: owner, Notebook: &Notebook{ID: book, Owner: owner}},
		{ID: direct, Owner: owner},
		{ID: plain, Owner: owner},
	}
	got, err := LoadNotes(ctx, pool, family, member, notes)
	if err != nil {
		t.Fatal(err)
	}
	if a := got[inBook]; !a.Visible || !a.CanEdit || a.CanManage || !a.Shared || len(a.Shares) != 0 {
		t.Errorf("note in a shared notebook: %+v", a)
	}
	a := got[direct]
	if !a.Visible || !a.CanEdit || !a.Shared {
		t.Errorf("directly shared note: %+v", a)
	}
	if len(a.Shares) != 2 || a.Shares[0].ID != second || a.Shares[1].ID != first {
		t.Errorf("direct shares are ordered by created_at then id: %+v", a.Shares)
	}
	if got[plain].Visible {
		t.Errorf("a share recorded under another family must not count: %+v", got[plain])
	}
	strangerView, err := LoadNotes(ctx, pool, family, stranger, notes[2:])
	if err != nil {
		t.Fatal(err)
	}
	if strangerView[plain].Visible {
		t.Error("the other family's share must not reach the stranger")
	}

	single, err := LoadNote(ctx, pool, family, member, notes[1])
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(single, got[direct]) {
		t.Errorf("LoadNote %+v differs from LoadNotes %+v", single, got[direct])
	}
	empty, err := LoadNotes(ctx, pool, family, member, nil)
	if err != nil || len(empty) != 0 {
		t.Fatalf("no notes: %v %v", empty, err)
	}

	nb, err := LoadNotebook(ctx, pool, family, member, Notebook{ID: book, Owner: owner})
	if err != nil {
		t.Fatal(err)
	}
	if nb != (NotebookAccess{Visible: true, CanFile: true}) {
		t.Errorf("notebook: %+v", nb)
	}
}

func TestVisibilityQueriesAgreeWithThePolicy(t *testing.T) {
	ctx, pool := database(t)
	type fixture struct {
		note Note
	}
	var fixtures []fixture
	users := []pgtype.UUID{owner, member, stranger, nobody}
	owners := []pgtype.UUID{owner, member, nobody}
	var notebooks []Notebook
	for _, o := range owners {
		for _, home := range []bool{false, true} {
			nbID := insertNotebook(ctx, t, pool, o, home)
			notebooks = append(notebooks, Notebook{ID: nbID, Owner: o, Home: home})
		}
	}
	notebookShareKinds := []struct {
		subject    pgtype.UUID
		permission int16
	}{{nobody, PermissionView}, {member, PermissionEdit}, {stranger, PermissionView}}
	for i, nb := range notebooks {
		kind := notebookShareKinds[i%len(notebookShareKinds)]
		if i%4 != 3 {
			insertShare(ctx, t, pool, nil, &nb.ID, kind.subject, kind.permission, time.Now())
		}
	}
	directKinds := []pgtype.UUID{{}, member, stranger}
	n := 0
	for _, o := range owners {
		for bi := -1; bi < len(notebooks); bi++ {
			var nb *Notebook
			if bi >= 0 {
				copyNB := notebooks[bi]
				nb = &copyNB
			}
			var bookID *int64
			if nb != nil {
				bookID = &nb.ID
			}
			for di, kind := range directKinds {
				noteID := insertNote(ctx, t, pool, o, bookID, false)
				if di > 0 {
					insertShare(ctx, t, pool, &noteID, nil, kind, PermissionView, time.Now())
				} else if n%2 == 0 {
					insertShare(ctx, t, pool, &noteID, nil, nobody, PermissionView, time.Now())
				}
				n++
				fixtures = append(fixtures, fixture{note: Note{ID: noteID, Owner: o, Notebook: nb}})
			}
		}
	}
	trashed := insertNote(ctx, t, pool, nobody, nil, true)

	notes := make([]Note, 0, len(fixtures))
	ids := make([]int64, 0, len(fixtures)+1)
	for _, f := range fixtures {
		notes = append(notes, f.note)
		ids = append(ids, f.note.ID)
	}
	ids = append(ids, trashed)
	bookIDs := make([]int64, 0, len(notebooks))
	for _, nb := range notebooks {
		bookIDs = append(bookIDs, nb.ID)
	}
	for _, user := range users {
		policy, err := LoadNotes(ctx, pool, family, user, notes)
		if err != nil {
			t.Fatal(err)
		}
		var want []int64
		for _, f := range fixtures {
			if policy[f.note.ID].Visible {
				want = append(want, f.note.ID)
			}
		}
		got, err := VisibleNoteIDs(ctx, pool, family, user, ids)
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(got, want) {
			t.Errorf("user %s: query sees %v, policy sees %v", pgconv.UUIDString(user), got, want)
		}

		var wantBooks []int64
		for _, nb := range notebooks {
			a, err := LoadNotebook(ctx, pool, family, user, nb)
			if err != nil {
				t.Fatal(err)
			}
			if a.Visible {
				wantBooks = append(wantBooks, nb.ID)
			}
		}
		gotBooks, err := VisibleNotebookIDs(ctx, pool, family, user, bookIDs)
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(gotBooks, wantBooks) {
			t.Errorf("user %s: notebook query sees %v, policy sees %v", pgconv.UUIDString(user), gotBooks, wantBooks)
		}
	}
	other := pgconv.MustUUID("99999999-9999-9999-9999-999999999999")
	if got, err := VisibleNoteIDs(ctx, pool, other, owner, ids); err != nil || len(got) != 0 {
		t.Fatalf("another family sees %v (%v)", got, err)
	}
}

func TestRecordedRemovedReadsTheProjection(t *testing.T) {
	ctx, pool := database(t)
	other := pgconv.MustUUID("99999999-9999-9999-9999-999999999999")
	if _, err := pool.Exec(ctx, `INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
		VALUES ($1, $2, 3, true), ($1, $3, 4, false), ($4, $3, 5, true)`, family, member, stranger, other); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		user pgtype.UUID
		want bool
	}{{member, true}, {stranger, false}, {owner, false}}
	for _, c := range cases {
		var got bool
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			var err error
			got, err = RecordedRemoved(ctx, tx, family, c.user)
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("RecordedRemoved(%s) = %v, want %v", pgconv.UUIDString(c.user), got, c.want)
		}
	}
}

func TestRecordedRemovedWaitsForTheMemberLock(t *testing.T) {
	ctx, pool := database(t)
	holder, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(ctx) }()
	if err := LockMember(ctx, holder, family, member); err != nil {
		t.Fatal(err)
	}
	var javaKey, goKey int64
	if err := pool.QueryRow(ctx, `SELECT hashtextextended($1::text || '/' || $2::text, 0)`,
		"22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333").Scan(&javaKey); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT (classid::bigint << 32) | objid::bigint FROM pg_locks
		WHERE locktype = 'advisory' AND objsubid = 1 AND granted
		  AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`).Scan(&goKey); err != nil {
		t.Fatal(err)
	}
	if goKey != javaKey {
		t.Fatalf("lock key %d differs from the Java key %d", goKey, javaKey)
	}

	done := make(chan bool, 1)
	go func() {
		var removed bool
		_ = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			var err error
			removed, err = RecordedRemoved(ctx, tx, family, member)
			return err
		})
		done <- removed
	}()
	select {
	case <-done:
		t.Fatal("RecordedRemoved did not wait for the member lock")
	case <-time.After(300 * time.Millisecond):
	}
	if _, err := holder.Exec(ctx, `INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
		VALUES ($1, $2, 3, true)`, family, member); err != nil {
		t.Fatal(err)
	}
	if err := holder.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case removed := <-done:
		if !removed {
			t.Fatal("RecordedRemoved must see the removal committed while it waited")
		}
	case <-time.After(10 * time.Second):
		t.Fatal("RecordedRemoved never finished")
	}

	unrelated := make(chan struct{})
	holder2, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder2.Rollback(ctx) }()
	if err := LockMember(ctx, holder2, family, member); err != nil {
		t.Fatal(err)
	}
	go func() {
		_ = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			_, err := RecordedRemoved(ctx, tx, family, stranger)
			return err
		})
		close(unrelated)
	}()
	select {
	case <-unrelated:
	case <-time.After(10 * time.Second):
		t.Fatal("another member's lock must not block")
	}
}

func TestMembershipEndedFollowsTheGeneration(t *testing.T) {
	ctx, pool := database(t)
	if _, err := pool.Exec(ctx, `INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
		VALUES ($1, $2, 3, true), ($1, $3, 4, false)`, family, member, stranger); err != nil {
		t.Fatal(err)
	}
	m := Membership{Conn: pool}
	cases := []struct {
		user       pgtype.UUID
		generation int64
		want       bool
	}{{member, 2, true}, {member, 0, true}, {member, 3, false}, {stranger, 0, false}, {owner, 0, false}}
	for _, c := range cases {
		got, err := m.Ended(ctx, family, c.user, c.generation)
		if err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("Ended(%s, %d) = %v, want %v", pgconv.UUIDString(c.user), c.generation, got, c.want)
		}
	}
}

func insertNotebook(ctx context.Context, t *testing.T, pool *pgxpool.Pool, o pgtype.UUID, home bool) int64 {
	t.Helper()
	var nbID int64
	if err := pool.QueryRow(ctx, `INSERT INTO groups (title, color, version, created_at, updated_at, family_id,
		owner_user_id, home) VALUES ('book', 'blue', 0, now(), now(), $1, $2, $3) RETURNING id`,
		family, o, home).Scan(&nbID); err != nil {
		t.Fatal(err)
	}
	return nbID
}

func insertNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool, o pgtype.UUID, book *int64, trashed bool) int64 {
	t.Helper()
	var noteID int64
	if err := pool.QueryRow(ctx, `INSERT INTO notes (title, status, priority, version, created_at, updated_at,
		family_id, owner_user_id, group_id, deleted_at)
		VALUES ('n', 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2, $3, CASE WHEN $4::bool THEN now() END)
		RETURNING id`, family, o, book, trashed).Scan(&noteID); err != nil {
		t.Fatal(err)
	}
	return noteID
}

func insertShare(ctx context.Context, t *testing.T, pool *pgxpool.Pool, noteID, notebookID *int64,
	to pgtype.UUID, permission int16, at time.Time) int64 {
	t.Helper()
	subject := SubjectFamily
	if to.Valid {
		subject = SubjectMember
	}
	var shareID int64
	if err := pool.QueryRow(ctx, `INSERT INTO shares (family_id, note_id, notebook_id, subject, member_user_id,
		permission, granted_by_user_id, version, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $8) RETURNING id`,
		family, noteID, notebookID, subject, to, permission, owner, at).Scan(&shareID); err != nil {
		t.Fatal(err)
	}
	return shareID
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
	name := "notes_access_" + hex.EncodeToString(suffix[:])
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
