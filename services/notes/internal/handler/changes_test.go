package handler

import (
	"context"
	"encoding/base64"
	"strconv"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func (e h2Env) asLocale(user, locale string) context.Context {
	return fmauth.WithClaims(e.ctx, &fmauth.Claims{UserID: user, FamilyID: h2Family, Locale: locale})
}

func h2Changes(t *testing.T, ctx context.Context, e h2Env, cursor string, size int32) *notesv1.ListNoteChangesResponse {
	t.Helper()
	resp, err := e.h.ListNoteChanges(ctx, connect.NewRequest(&notesv1.ListNoteChangesRequest{Cursor: cursor, PageSize: size}))
	if err != nil {
		t.Fatal(err)
	}
	return resp.Msg
}

func h2Cursor(t *testing.T, token string) []string {
	t.Helper()
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		t.Fatalf("cursor %q: %v", token, err)
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 5 {
		t.Fatalf("cursor %q decodes to %q", token, raw)
	}
	return parts
}

func h2Encode(parts ...string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strings.Join(parts, "|")))
}

func TestChangesHomeNotebookLocaleOrder(t *testing.T) {
	cases := []struct {
		claim, field, want string
	}{
		{"uk", "en", "Home"},
		{"uk", "EN_gb", "Home"},
		{"en", "", "Home"},
		{"en", "fr", "Home"},
		{"en-US", " ", "Home"},
		{"uk", "", "Дім"},
		{"", "", "Дім"},
		{"de", "xx", "Дім"},
		{"en", "uk-UA", "Дім"},
	}
	for _, c := range cases {
		e := h2Setup(t)
		resp, err := e.h.ListNoteChanges(e.asLocale(h2Owner, c.claim), connect.NewRequest(&notesv1.ListNoteChangesRequest{Locale: c.field}))
		if err != nil {
			t.Fatal(err)
		}
		if len(resp.Msg.GetNotebooks()) != 1 || resp.Msg.GetNotebooks()[0].GetName() != c.want {
			t.Fatalf("claim %q field %q: notebooks %v, want %q", c.claim, c.field, resp.Msg.GetNotebooks(), c.want)
		}
		again := h2Changes(t, e.asLocale(h2Alice, "en"), e, "", 0)
		if len(again.GetNotebooks()) != 1 || again.GetNotebooks()[0].GetName() != c.want {
			t.Fatalf("a second member's sync made another home: %v", again.GetNotebooks())
		}
		if n := e.count(t, `SELECT count(*) FROM shares WHERE subject = 2 AND permission = 2 AND notebook_id IS NOT NULL`); n != 1 {
			t.Fatalf("%d family edit shares on the home notebook", n)
		}
		if n := e.count(t, `SELECT count(*) FROM note_event_outbox`); n != 0 {
			t.Fatalf("creating the home notebook enqueued %d events", n)
		}
	}
}

func TestChangesCursorFlow(t *testing.T) {
	e := h2Setup(t)
	start := time.Now().Unix()
	first := h2Changes(t, e.as(h2Owner), e, "", 0)
	if first.GetHasMore() || len(first.GetNotebooks()) != 1 || len(first.GetNotes()) != 0 {
		t.Fatalf("first sync = %v", first)
	}
	c := h2Cursor(t, first.GetNextCursor())
	if c[0] != h2Family || c[1] != h2Owner || c[2] != c[3] || c[2] == "0" {
		t.Fatalf("first cursor = %v", c)
	}
	if at, _ := strconv.ParseInt(c[4], 10, 64); at < start-5 || at > time.Now().Unix()+5 {
		t.Fatalf("caught-up time %s is not now", c[4])
	}
	idle := h2Changes(t, e.as(h2Owner), e, first.GetNextCursor(), 0)
	if len(idle.GetNotes())+len(idle.GetNotebooks())+len(idle.GetRemovedNoteIds()) != 0 || h2Cursor(t, idle.GetNextCursor())[2] != c[2] {
		t.Fatalf("idle sync = %v", idle)
	}
	noteID := e.note(t, h2Owner, nil, false)
	step := h2Changes(t, e.as(h2Owner), e, idle.GetNextCursor(), 0)
	if len(step.GetNotes()) != 1 || step.GetNotes()[0].GetId() != h2ID(noteID) || !step.GetNotes()[0].GetCanEdit() {
		t.Fatalf("step = %v", step)
	}
	crafted := h2Encode(h2Family, h2Owner, c[2], c[3], strconv.FormatInt(time.Now().Add(-89*24*time.Hour).Unix(), 10))
	if replay := h2Changes(t, e.as(h2Owner), e, crafted, 0); len(replay.GetNotes()) != 1 {
		t.Fatalf("a Java-format cursor replay = %v", replay)
	}
	if other := h2Changes(t, e.as(h2Alice), e, "", 0); len(other.GetNotes()) != 0 {
		t.Fatalf("another member sees the owner's private note: %v", other)
	}
	stale := func(token string) {
		t.Helper()
		_, err := e.h.ListNoteChanges(e.as(h2Owner), connect.NewRequest(&notesv1.ListNoteChangesRequest{Cursor: token}))
		h2Want(t, err, connect.CodeFailedPrecondition, "", "this cursor can no longer be used, sync from the start")
	}
	_, err := e.h.ListNoteChanges(e.as(h2Alice), connect.NewRequest(&notesv1.ListNoteChangesRequest{Cursor: step.GetNextCursor()}))
	h2Want(t, err, connect.CodeFailedPrecondition, "", "this cursor can no longer be used, sync from the start")
	stale(h2Encode(h2Family, h2Owner, c[2], c[3], strconv.FormatInt(time.Now().Add(-91*24*time.Hour).Unix(), 10)))
	stale(h2Encode(h2Family, h2Owner, "100000", c[3], c[4]))
	stale(h2Encode("99999999-9999-9999-9999-999999999999", h2Owner, c[2], c[3], c[4]))
	for _, token := range []string{
		"!!!", " ",
		h2Encode(h2Family, h2Owner, "1", "1"),
		h2Encode(h2Family, h2Owner, "1", "1", "1", "1"),
		h2Encode("family", h2Owner, "1", "1", "1"),
		h2Encode(h2Family, h2Owner, "x", "1", "1"),
		h2Encode(h2Family, h2Owner, "1", "1", "99999999999999999"),
	} {
		_, err := e.h.ListNoteChanges(e.as(h2Owner), connect.NewRequest(&notesv1.ListNoteChangesRequest{Cursor: token}))
		h2Want(t, err, connect.CodeInvalidArgument, "", "cursor is not valid")
	}
	_, err = e.h.ListNoteChanges(e.as("not-a-uuid"), connect.NewRequest(&notesv1.ListNoteChangesRequest{}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "the caller's subject is not a user id")
}

func TestChangesPagingAndRemovals(t *testing.T) {
	e := h2Setup(t)
	h2Changes(t, e.as(h2Owner), e, "", 0)
	start := h2Changes(t, e.as(h2Alice), e, "", 0)
	var made []int64
	for range 5 {
		made = append(made, e.note(t, h2Owner, nil, false))
	}
	page := h2Changes(t, e.as(h2Owner), e, "", 2)
	if !page.GetHasMore() || len(page.GetNotes())+len(page.GetNotebooks()) != 2 {
		t.Fatalf("page of two = %v", page)
	}
	if c := h2Cursor(t, page.GetNextCursor()); c[2] == c[3] {
		t.Fatalf("a partial page closed the cursor: %v", c)
	}
	token, seen := "", 0
	for range 10 {
		resp := h2Changes(t, e.as(h2Owner), e, token, 2)
		seen += len(resp.GetNotes())
		token = resp.GetNextCursor()
		if !resp.GetHasMore() {
			break
		}
	}
	if seen != len(made) {
		t.Fatalf("drained %d notes, want %d", seen, len(made))
	}
	if big := h2Changes(t, e.as(h2Owner), e, "", 1000); big.GetHasMore() || len(big.GetNotes()) != 5 {
		t.Fatalf("page size 1000 = %v", big)
	}

	shared, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(made[0]), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Alice,
	}))
	if err != nil {
		t.Fatal(err)
	}
	visible := h2Changes(t, e.as(h2Alice), e, start.GetNextCursor(), 0)
	if len(visible.GetNotes()) != 1 || visible.GetNotes()[0].GetId() != h2ID(made[0]) {
		t.Fatalf("shared note in the feed = %v", visible)
	}
	if _, err := e.h.Unshare(e.as(h2Owner), connect.NewRequest(&notesv1.UnshareRequest{
		NoteId: h2ID(made[0]), ShareId: shared.Msg.GetShare().GetId(),
	})); err != nil {
		t.Fatal(err)
	}
	lost := h2Changes(t, e.as(h2Alice), e, visible.GetNextCursor(), 0)
	if len(lost.GetNotes()) != 0 || strings.Join(lost.GetRemovedNoteIds(), ",") != h2ID(made[0]) {
		t.Fatalf("after unshare = %v", lost)
	}
}
