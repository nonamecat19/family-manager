package journal

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
)

func plainCanonical(blocks, content *string) (string, error) {
	if blocks != nil {
		return *blocks, nil
	}
	if content != nil {
		return "plain:" + *content, nil
	}
	return "[]", nil
}

func ptr(s string) *string { return &s }

func snapshot(id int64, title, blocks string) NoteSnapshot {
	return NoteSnapshot{ID: id, FamilyID: family, Title: title, Blocks: ptr(blocks), Owner: owner}
}

func history(ctx context.Context, t *testing.T, pool *pgxpool.Pool, note int64) []Version {
	t.Helper()
	got, err := VersionsPage(ctx, pool, note, NewestVersion, 100)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func blocksOf(vs []Version) []string {
	out := make([]string, 0, len(vs))
	for _, v := range vs {
		out = append(out, v.Blocks)
	}
	return out
}

func TestEveryReplacementKeepsThePreviousText(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	v := Versions{Canonical: plainCanonical}
	for _, text := range []string{"one", "two"} {
		if err := v.BeforeReplace(ctx, pool, snapshot(note, "recipe", text), owner); err != nil {
			t.Fatal(err)
		}
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"two", "one"}) {
		t.Fatalf("history %v", got)
	}
	if err := v.BeforeReplace(ctx, pool, snapshot(note, "recipe", "two"), owner); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); len(got) != 2 {
		t.Fatalf("an unchanged snapshot must add nothing: %v", got)
	}
	if err := v.BeforeReplace(ctx, pool, snapshot(note, "renamed", "two"), owner); err != nil {
		t.Fatal(err)
	}
	if got := history(ctx, t, pool, note); len(got) != 3 || got[0].Title != "renamed" {
		t.Fatalf("a new title is a new version: %+v", got)
	}
}

func TestTheAuthorIsTheLastEditorOrElseTheOwner(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	v := Versions{Canonical: plainCanonical}
	if err := v.BeforeReplace(ctx, pool, snapshot(note, "t", "a"), other); err != nil {
		t.Fatal(err)
	}
	edited := snapshot(note, "t", "b")
	edited.LastEditedBy = third
	if err := v.BeforeReplace(ctx, pool, edited, pgtype.UUID{}); err != nil {
		t.Fatal(err)
	}
	h := history(ctx, t, pool, note)
	if h[1].AuthorUserID != owner || h[1].EditorUserID != other {
		t.Errorf("first: author %s editor %s", pgconv.UUIDString(h[1].AuthorUserID), pgconv.UUIDString(h[1].EditorUserID))
	}
	if h[0].AuthorUserID != third || h[0].EditorUserID.Valid {
		t.Errorf("second: author %s editor %s", pgconv.UUIDString(h[0].AuthorUserID), pgconv.UUIDString(h[0].EditorUserID))
	}
}

func TestBeforeEditKeepsOneSnapshotPerEditorPerTenMinutes(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	now := time.Now()
	v := Versions{Canonical: plainCanonical, Now: func() time.Time { return now }}

	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "a"), owner); err != nil {
		t.Fatal(err)
	}
	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "b"), owner); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"a"}) {
		t.Fatalf("the same editor within ten minutes adds nothing: %v", got)
	}
	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "b"), other); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"b", "a"}) {
		t.Fatalf("another editor gets a snapshot: %v", got)
	}
	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "c"), pgtype.UUID{}); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"c", "b", "a"}) {
		t.Fatalf("no editor is never recent: %v", got)
	}
	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "c"), pgtype.UUID{}); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); len(got) != 3 {
		t.Fatalf("an unchanged snapshot is still not stored: %v", got)
	}

	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "d"), other); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"d", "c", "b", "a"}) {
		t.Fatalf("the latest version's editor decides: %v", got)
	}
	if err := v.BeforeEdit(ctx, pool, snapshot(note, "t", "e"), other); err != nil {
		t.Fatal(err)
	}
	if got := len(history(ctx, t, pool, note)); got != 4 {
		t.Fatalf("the same editor right after: %d versions", got)
	}
	later := Versions{Canonical: plainCanonical, Now: func() time.Time { return now.Add(VersionInterval + time.Second) }}
	if err := later.BeforeEdit(ctx, pool, snapshot(note, "t", "e"), other); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); got[0] != "e" {
		t.Fatalf("after ten minutes the same editor gets a snapshot: %v", got)
	}
}

func TestTheSnapshotUsesTheCanonicalBlocks(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	v := Versions{Canonical: plainCanonical}
	legacy := NoteSnapshot{ID: note, FamilyID: family, Title: "t", Content: ptr("old text"), Owner: owner}
	if err := v.BeforeReplace(ctx, pool, legacy, owner); err != nil {
		t.Fatal(err)
	}
	if got := blocksOf(history(ctx, t, pool, note)); !slices.Equal(got, []string{"plain:old text"}) {
		t.Fatalf("got %v", got)
	}
	boom := errors.New("bad blocks")
	failing := Versions{Canonical: func(*string, *string) (string, error) { return "", boom }}
	if err := failing.BeforeEdit(ctx, pool, legacy, other); !errors.Is(err, boom) {
		t.Fatalf("got %v", err)
	}
}

func TestPagesThroughHistory(t *testing.T) {
	ctx, pool := database(t)
	note := insertNote(ctx, t, pool, owner)
	v := Versions{Canonical: plainCanonical}
	for _, text := range []string{"0", "1", "2"} {
		if err := v.BeforeReplace(ctx, pool, snapshot(note, "long", text), owner); err != nil {
			t.Fatal(err)
		}
	}
	first, err := VersionsPage(ctx, pool, note, NewestVersion, 2)
	if err != nil {
		t.Fatal(err)
	}
	second, err := VersionsPage(ctx, pool, note, first[1].ID, 2)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(blocksOf(first), []string{"2", "1"}) || !slices.Equal(blocksOf(second), []string{"0"}) {
		t.Fatalf("first %v second %v", blocksOf(first), blocksOf(second))
	}
}

func TestAVersionOfAnotherNoteCannotBeFoundThroughThisOne(t *testing.T) {
	ctx, pool := database(t)
	secret := insertNote(ctx, t, pool, owner)
	own := insertNote(ctx, t, pool, other)
	v := Versions{Canonical: plainCanonical}
	if err := v.BeforeReplace(ctx, pool, snapshot(secret, "secret", "hidden"), owner); err != nil {
		t.Fatal(err)
	}
	version := history(ctx, t, pool, secret)[0]
	if _, found, err := FindVersion(ctx, pool, own, version.ID); err != nil || found {
		t.Fatalf("found %v err %v", found, err)
	}
	got, found, err := FindVersion(ctx, pool, secret, version.ID)
	if err != nil || !found || got.Blocks != "hidden" || got.Title != "secret" || got.CreatedAt.IsZero() {
		t.Fatalf("got %+v %v %v", got, found, err)
	}
}

func TestVersionsLiveNinetyDaysButTheNewestTwentyStay(t *testing.T) {
	ctx, pool := database(t)
	old := insertNote(ctx, t, pool, owner)
	fresh := insertNote(ctx, t, pool, owner)
	v := Versions{Canonical: plainCanonical}
	for i := range AlwaysKept + 5 {
		text := strings.Repeat("x", i+1)
		if err := v.BeforeReplace(ctx, pool, snapshot(old, "old", text), owner); err != nil {
			t.Fatal(err)
		}
		if err := v.BeforeReplace(ctx, pool, snapshot(fresh, "fresh", text), owner); err != nil {
			t.Fatal(err)
		}
	}
	exec(ctx, t, pool, `UPDATE note_versions SET created_at = now() - interval '91 days' WHERE note_id = $1`, old)

	pruned, err := PruneVersions(ctx, pool, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if pruned != 5 || len(history(ctx, t, pool, old)) != AlwaysKept || len(history(ctx, t, pool, fresh)) != AlwaysKept+5 {
		t.Fatalf("pruned %d, old %d, fresh %d", pruned, len(history(ctx, t, pool, old)), len(history(ctx, t, pool, fresh)))
	}
	if newest := history(ctx, t, pool, old)[0].Blocks; newest != strings.Repeat("x", AlwaysKept+5) {
		t.Fatalf("the newest must stay, got %q", newest)
	}
}

func TestSearchTermsMatchJava(t *testing.T) {
	long := strings.Repeat("a", 99) + "😀b"
	cases := []struct {
		query string
		want  []string
	}{
		{"  молоко   сир ", []string{"молоко", "сир"}},
		{"' ’ʼ м'ята", []string{"м'ята"}},
		{"a b c d e f g h i j", []string{"a", "b", "c", "d", "e", "f", "g", "h"}},
		{strings.Repeat("я", 120), []string{strings.Repeat("я", 100)}},
		{long, []string{strings.Repeat("a", 99) + "?"}},
		{"a b", []string{"a", "b"}},
		{" a", []string{"a"}},
		{"\u001fa\u001f b", []string{"a\u001f", "b"}},
		{"a b　c", []string{"a", "b", "c"}},
		{"", []string{}},
		{"   ", []string{}},
		{"100%", []string{"100%"}},
	}
	for _, c := range cases {
		if got := SearchTerms(c.query); !slices.Equal(got, c.want) {
			t.Errorf("SearchTerms(%q) = %q, want %q", c.query, got, c.want)
		}
	}
}

func found(ctx context.Context, t *testing.T, pool *pgxpool.Pool, fam pgtype.UUID, query string) Matches {
	t.Helper()
	var m Matches
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var err error
		m, err = FindNotes(ctx, tx, fam, query)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func all(m Matches) []int64 {
	out := append(append([]int64{}, m.ByTitle...), m.Elsewhere...)
	slices.Sort(out)
	return out
}

func searchNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool, title, body string) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO notes (title, content, status, priority, version, created_at, updated_at,
		family_id, owner_user_id) VALUES ($1, $2, 'ACTIVE', 'NORMAL', 0, now(), now(), $3, $4) RETURNING id`,
		title, body, family, owner).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestApostrophesAndTheLettersIAndYiDoNotMatter(t *testing.T) {
	ctx, pool := database(t)
	mint := searchNote(ctx, t, pool, "Чай", "м’ята і чебрець")
	travel := searchNote(ctx, t, pool, "Поїздка", "квитки")
	for _, q := range []string{"м'ята", "мʼята", "мята", "М’ЯТА"} {
		if got := all(found(ctx, t, pool, family, q)); !slices.Equal(got, []int64{mint}) {
			t.Errorf("%s: %v", q, got)
		}
	}
	for _, q := range []string{"поізд", "поїзд"} {
		if got := found(ctx, t, pool, family, q); !slices.Equal(got.ByTitle, []int64{travel}) || len(got.Elsewhere) != 0 {
			t.Errorf("%s: %+v", q, got)
		}
	}
}

func TestWordFormsAndTyposStillFindTheNote(t *testing.T) {
	ctx, pool := database(t)
	shopping := searchNote(ctx, t, pool, "Покупки", "купити молоко та сир")
	searchNote(ctx, t, pool, "Інше", "пофарбувати паркан")
	for _, q := range []string{"молока", "молко", "молоко сир"} {
		if got := all(found(ctx, t, pool, family, q)); !slices.Equal(got, []int64{shopping}) {
			t.Errorf("%s: %v", q, got)
		}
	}
	for _, q := range []string{"молоко паркан", "100%", "'"} {
		if got := all(found(ctx, t, pool, family, q)); len(got) != 0 {
			t.Errorf("%s: %v", q, got)
		}
	}
}

func TestCommentsAreSearchedAndTitleMatchesAreFlagged(t *testing.T) {
	ctx, pool := database(t)
	titled := searchNote(ctx, t, pool, "Паспорт", "нічого")
	older := searchNote(ctx, t, pool, "Документи", "паспорт у шухляді")
	newer := searchNote(ctx, t, pool, "Справи", "порожньо")
	exec(ctx, t, pool, `INSERT INTO note_comments (family_id, note_id, author_user_id, body, version, created_at, updated_at)
		VALUES ($1, $2, $3, 'не забудь паспорт', 0, now(), now())`, family, newer, owner)
	got := found(ctx, t, pool, family, "паспорт")
	elsewhere := append([]int64{}, got.Elsewhere...)
	slices.Sort(elsewhere)
	if !slices.Equal(got.ByTitle, []int64{titled}) || !slices.Equal(elsewhere, []int64{older, newer}) {
		t.Fatalf("got %+v", got)
	}
}

func TestAttachedFileNamesAreSearchedOnceConfirmed(t *testing.T) {
	ctx, pool := database(t)
	id := searchNote(ctx, t, pool, "Гарантія", "холодильник")
	exec(ctx, t, pool, `INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name, content_type,
		size_bytes, object_key) VALUES ($1, $2, $3, 'квитанція.pdf', 'application/pdf', 1, 'k')`, family, id, owner)
	if got := all(found(ctx, t, pool, family, "квитанція")); len(got) != 0 {
		t.Fatalf("unconfirmed: %v", got)
	}
	exec(ctx, t, pool, `UPDATE note_attachments SET confirmed_at = now() WHERE note_id = $1`, id)
	if got := all(found(ctx, t, pool, family, "квитанція")); !slices.Equal(got, []int64{id}) {
		t.Fatalf("confirmed: %v", got)
	}
}

func TestOnlyTheCallersFamilyIsSearched(t *testing.T) {
	ctx, pool := database(t)
	a := searchNote(ctx, t, pool, "Секретний подарунок", "велосипед")
	b := searchNote(ctx, t, pool, "Список", "велосипедний насос")
	if got := all(found(ctx, t, pool, family, "велосипед")); !slices.Equal(got, []int64{a, b}) {
		t.Fatalf("got %v", got)
	}
	if got := all(found(ctx, t, pool, pgconv.MustUUID("99999999-9999-9999-9999-999999999999"), "велосипед")); len(got) != 0 {
		t.Fatalf("another family: %v", got)
	}
}

func TestAnEditIsSearchableAtOnce(t *testing.T) {
	ctx, pool := database(t)
	id := searchNote(ctx, t, pool, "Рецепт", "борщ")
	exec(ctx, t, pool, `UPDATE notes SET content = 'вареники' WHERE id = $1`, id)
	if got := all(found(ctx, t, pool, family, "борщ")); len(got) != 0 {
		t.Fatalf("old text: %v", got)
	}
	if got := all(found(ctx, t, pool, family, "вареники")); !slices.Equal(got, []int64{id}) {
		t.Fatalf("new text: %v", got)
	}
}

func TestFindNotesLeavesTheSessionSettingsAsJavaDid(t *testing.T) {
	ctx, pool := database(t)
	searchNote(ctx, t, pool, "Рецепт", "борщ")
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := FindNotes(ctx, tx, family, "борщ"); err != nil {
			return err
		}
		var threshold, seqscan string
		if err := tx.QueryRow(ctx, `SELECT current_setting('pg_trgm.word_similarity_threshold'), current_setting('enable_seqscan')`).
			Scan(&threshold, &seqscan); err != nil {
			return err
		}
		if threshold != "0.45" || seqscan != "on" {
			t.Errorf("threshold %s seqscan %s", threshold, seqscan)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestFiveThousandNotesAreSearchedWithinTheBudget(t *testing.T) {
	ctx, pool := database(t)
	exec(ctx, t, pool, `INSERT INTO notes (title, content, status, priority, version, created_at, updated_at, family_id,
		owner_user_id) SELECT 'Нотатка ' || n, (SELECT string_agg((ARRAY['молоко', 'квитки',
		'школа', 'ремонт', 'відпустка', 'лікар', 'садок', 'рахунок', 'подарунок', 'машина'])
		[1 + (n + w * w) % 10] || ' ' || substr(md5(n::text || w::text), 1, 7), ' ')
		FROM generate_series(1, 40) w), 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2
		FROM generate_series(1, 5000) n`, family, owner)
	wanted := searchNote(ctx, t, pool, "Ключі", "запасні ключі у сусідки")
	exec(ctx, t, pool, `ANALYZE note_search`)
	exec(ctx, t, pool, `ANALYZE notes`)
	for _, q := range []string{"сусідка", "відпустка", "ключі"} {
		best := time.Hour
		for range 3 {
			started := time.Now()
			found(ctx, t, pool, family, q)
			best = min(best, time.Since(started))
		}
		if best >= 300*time.Millisecond {
			t.Errorf("%s took %v", q, best)
		}
	}
	if got := all(found(ctx, t, pool, family, "сусідка")); !slices.Equal(got, []int64{wanted}) {
		t.Fatalf("got %v", got)
	}
}
