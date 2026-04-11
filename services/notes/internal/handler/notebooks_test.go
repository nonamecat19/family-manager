package handler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	fmauth "github.com/nnc/family-manager/libs/go/auth"
	commonv1 "github.com/nnc/family-manager/sdk/go/common/v1"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

const (
	testFamily = "22222222-2222-2222-2222-222222222222"
	testOwner  = "11111111-1111-1111-1111-111111111111"
	testOther  = "33333333-3333-3333-3333-333333333333"
)

type rig struct {
	t    *testing.T
	h    *Handler
	pool *pgxpool.Pool
}

func newRig(t *testing.T) *rig {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("NOTES_TEST_DATABASE_URL is not set, and REQUIRE_INTEGRATION is set")
		}
		t.Skip("NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	conn, err := pgx.Connect(ctx, admin)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.Background()) })
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_handler_" + hex.EncodeToString(suffix[:])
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
	return &rig{t: t, h: New(Options{Pool: pool}), pool: pool}
}

func as(user string) context.Context {
	return fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: user, FamilyID: testFamily})
}

func ok[T any](t *testing.T, resp *connect.Response[T], err error) *T {
	t.Helper()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	return resp.Msg
}

func refused(t *testing.T, err error, code connect.Code, reason, message string) {
	t.Helper()
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("want %s %q, got %v", code, reason, err)
	}
	if cerr.Code() != code {
		t.Fatalf("code = %s, want %s (%v)", cerr.Code(), code, err)
	}
	got := ""
	for _, detail := range cerr.Details() {
		value, derr := detail.Value()
		if derr != nil {
			continue
		}
		if r, isReason := value.(*commonv1.ErrorReason); isReason {
			got = r.GetReason()
		}
	}
	if reason != "*" && got != reason {
		t.Fatalf("reason = %q, want %q", got, reason)
	}
	if message != "" && cerr.Message() != message {
		t.Fatalf("message = %q, want %q", cerr.Message(), message)
	}
}

func TestNotebookHomeLocale(t *testing.T) {
	cases := []struct{ claim, requested, want string }{
		{"", "", "Дім"},
		{"", "en", "Home"},
		{"", "en-GB", "Home"},
		{"", "EN_us", "Home"},
		{"", "de", "Дім"},
		{"en", "", "Home"},
		{"en", "uk", "Дім"},
		{"en", "fr-FR", "Home"},
		{" en ", "", "Home"},
	}
	for _, c := range cases {
		if got := homeName(homeLocale(c.claim, c.requested)); got != c.want {
			t.Fatalf("claim %q request %q = %q, want %q", c.claim, c.requested, got, c.want)
		}
	}
}

func TestNotebookHomeFirstOpenIsShared(t *testing.T) {
	r := newRig(t)
	var wg sync.WaitGroup
	results := make([][]*notesv1.Notebook, 4)
	for i := range results {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			user := testOwner
			if i%2 == 1 {
				user = testOther
			}
			resp, err := r.h.ListNotebooks(as(user), connect.NewRequest(&notesv1.ListNotebooksRequest{Locale: "en"}))
			if err != nil {
				t.Errorf("list notebooks: %v", err)
				return
			}
			results[i] = resp.Msg.GetNotebooks()
		}(i)
	}
	wg.Wait()
	if t.Failed() {
		return
	}
	for _, books := range results {
		if len(books) != 1 || books[0].GetName() != "Home" || books[0].GetId() != results[0][0].GetId() {
			t.Fatalf("home notebooks = %v", results)
		}
	}
	var shares int
	if err := r.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM shares WHERE notebook_id = $1 AND subject = 2 AND permission = 2",
		results[0][0].GetId()).Scan(&shares); err != nil || shares != 1 {
		t.Fatalf("family edit shares = %d %v", shares, err)
	}
}

func TestNotebookCRUD(t *testing.T) {
	r := newRig(t)
	created, err := r.h.CreateNotebook(as(testOwner), connect.NewRequest(&notesv1.CreateNotebookRequest{Name: "  Recipes  ", ParentId: "7"}))
	book := ok(t, created, err).GetNotebook()
	if book.GetName() != "Recipes" || book.GetOwnerUserId() != testOwner || book.GetNoteCount() != 0 {
		t.Fatalf("created %v", book)
	}
	_, err = r.h.CreateNotebook(as(testOwner), connect.NewRequest(&notesv1.CreateNotebookRequest{Name: " \t"}))
	refused(t, err, connect.CodeInvalidArgument, ReasonNameRequired, "name is required")
	_, err = r.h.CreateNotebook(as(testOwner), connect.NewRequest(&notesv1.CreateNotebookRequest{Name: strings.Repeat("я", 256)}))
	refused(t, err, connect.CodeInternal, "*", "")

	var noteID, noteVersion int64
	if err := r.pool.QueryRow(context.Background(), `INSERT INTO notes (title, status, priority, group_id, version,
		created_at, updated_at, family_id, owner_user_id) VALUES ('inside', 'ACTIVE', 'NORMAL', $1, 0, now(), now(), $2, $3)
		RETURNING id, version`, book.GetId(), testFamily, testOwner).Scan(&noteID, &noteVersion); err != nil {
		t.Fatal(err)
	}
	updated, err := r.h.UpdateNotebook(as(testOwner), connect.NewRequest(&notesv1.UpdateNotebookRequest{
		NotebookId: book.GetId(), Name: " Cooking ", Archived: true,
	}))
	if got := ok(t, updated, err).GetNotebook(); got.GetName() != "Cooking" || got.GetArchived() || got.GetNoteCount() != 1 {
		t.Fatalf("updated %v", got)
	}
	_, err = r.h.UpdateNotebook(as(testOther), connect.NewRequest(&notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: "x"}))
	refused(t, err, connect.CodeNotFound, ReasonNotebookNotFound, "that notebook does not exist")
	_, err = r.h.UpdateNotebook(as(testOwner), connect.NewRequest(&notesv1.UpdateNotebookRequest{NotebookId: "abc", Name: "x"}))
	refused(t, err, connect.CodeInvalidArgument, "", "notebook_id is not a valid id")

	_, err = r.h.DeleteNotebook(as(testOwner), connect.NewRequest(&notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	var groupID *int64
	var version int64
	if err := r.pool.QueryRow(context.Background(), "SELECT group_id, version FROM notes WHERE id = $1",
		noteID).Scan(&groupID, &version); err != nil || groupID != nil || version != noteVersion {
		t.Fatalf("after the notebook delete the note has group %v version %d (%v)", groupID, version, err)
	}
	_, err = r.h.DeleteNotebook(as(testOwner), connect.NewRequest(&notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNotebookNotFound, "that notebook does not exist")
}

func TestNotebookNeedsAFamily(t *testing.T) {
	r := newRig(t)
	ctx := fmauth.WithClaims(context.Background(), &fmauth.Claims{UserID: testOwner})
	_, err := r.h.ListNotebooks(ctx, connect.NewRequest(&notesv1.ListNotebooksRequest{}))
	refused(t, err, connect.CodeFailedPrecondition, ReasonNoFamily, "")
}
