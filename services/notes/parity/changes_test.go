//go:build parity

package parity

import (
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

type cursor struct {
	Family, User      string
	After, CaughtUp   int64
	CaughtUpAtSeconds int64
}

func (c cursor) encode() string {
	raw := strings.Join([]string{c.Family, c.User, strconv.FormatInt(c.After, 10), strconv.FormatInt(c.CaughtUp, 10),
		strconv.FormatInt(c.CaughtUpAtSeconds, 10)}, "|")
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func parseCursor(t *testing.T, token string) cursor {
	t.Helper()
	if strings.ContainsAny(token, "=+/") {
		t.Fatalf("cursor %q is not unpadded base64url", token)
	}
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		t.Fatalf("cursor %q: %v", token, err)
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 5 {
		t.Fatalf("cursor %q decodes to %q, want family|user|after|caught_up|epoch_seconds", token, raw)
	}
	var c cursor
	c.Family, c.User = parts[0], parts[1]
	nums := []*int64{&c.After, &c.CaughtUp, &c.CaughtUpAtSeconds}
	for i, p := range parts[2:] {
		n, err := strconv.ParseInt(p, 10, 64)
		if err != nil || strconv.FormatInt(n, 10) != p {
			t.Fatalf("cursor part %d %q is not a plain decimal", i+2, p)
		}
		*nums[i] = n
	}
	return c
}

type feed struct {
	resp *notesv1.ListNoteChangesResponse
	raw  []byte
	next cursor
}

func changes(t *testing.T, u *User, token string, size int32) feed {
	t.Helper()
	var resp notesv1.ListNoteChangesResponse
	raw := u.Call("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: token, PageSize: size}, &resp)
	return feed{resp: &resp, raw: raw, next: parseCursor(t, resp.GetNextCursor())}
}

func drain(t *testing.T, u *User, token string) (feed, []string, []string, []string, []string) {
	t.Helper()
	var notes, books, gone, goneBooks []string
	var last feed
	for i := 0; i < 50; i++ {
		last = changes(t, u, token, 2)
		notes = append(notes, noteIDs(last.resp.GetNotes())...)
		for _, b := range last.resp.GetNotebooks() {
			books = append(books, b.GetId())
		}
		gone = append(gone, last.resp.GetRemovedNoteIds()...)
		goneBooks = append(goneBooks, last.resp.GetRemovedNotebookIds()...)
		token = last.resp.GetNextCursor()
		if !last.resp.GetHasMore() {
			return last, notes, books, gone, goneBooks
		}
	}
	t.Fatalf("the change feed did not end")
	return last, nil, nil, nil, nil
}

func TestChangesCursor(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, other := h.Owner, h.Members[0]
		start := time.Now().Unix()
		first := changes(t, owner, "", 0)
		homeBook := home(t, owner)
		Shape(t, first.raw, M{
			"notes": L{}, "notebooks": L{JNotebook(M{"id": homeBook.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "Дім"})},
			"removedNoteIds": L{}, "removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false,
		})
		c := first.next
		if c.Family != h.ID || c.User != owner.ID || c.After != c.CaughtUp || c.After < 1 {
			t.Fatalf("first cursor = %+v", c)
		}
		if c.CaughtUpAtSeconds < start-5 || c.CaughtUpAtSeconds > time.Now().Unix()+5 {
			t.Fatalf("cursor caught-up time %d is not now", c.CaughtUpAtSeconds)
		}
		idle := changes(t, owner, first.resp.GetNextCursor(), 0)
		Shape(t, idle.raw, M{"notes": L{}, "notebooks": L{}, "removedNoteIds": L{}, "removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false})
		if idle.next.After != c.After || idle.next.CaughtUp != c.CaughtUp {
			t.Fatalf("an idle sync moved the cursor %+v -> %+v", c, idle.next)
		}

		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Fresh"})
		step := changes(t, owner, idle.resp.GetNextCursor(), 0)
		Shape(t, step.raw, M{
			"notes":     L{JNote(M{"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Fresh", "lastEditedByUserId": owner.ID, "canEdit": true})},
			"notebooks": L{}, "removedNoteIds": L{}, "removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false,
		})
		if step.next.After <= c.After || step.next.After != step.next.CaughtUp {
			t.Fatalf("cursor after a change: %+v -> %+v", c, step.next)
		}
		crafted := cursor{Family: h.ID, User: owner.ID, After: c.After, CaughtUp: c.CaughtUp, CaughtUpAtSeconds: time.Now().Add(-89 * 24 * time.Hour).Unix()}
		replay := changes(t, owner, crafted.encode(), 0)
		sameIDs(t, "a Java-format cursor", noteIDs(replay.resp.GetNotes()), note.GetId())
		otherSees := changes(t, other, "", 0)
		if len(otherSees.resp.GetNotes()) != 0 {
			t.Fatalf("another member's first sync holds the owner's private note")
		}

		stale := Want{Code: "failed_precondition", Message: "this cursor can no longer be used, sync from the start"}
		Expect(t, other.Refuse("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: step.resp.GetNextCursor()}, &notesv1.ListNoteChangesResponse{}), stale)
		old := crafted
		old.CaughtUpAtSeconds = time.Now().Add(-91 * 24 * time.Hour).Unix()
		Expect(t, owner.Refuse("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: old.encode()}, &notesv1.ListNoteChangesResponse{}), stale)
		ahead := step.next
		ahead.After += 1000
		Expect(t, owner.Refuse("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: ahead.encode()}, &notesv1.ListNoteChangesResponse{}), stale)
		foreign := step.next
		foreign.Family = NewHousehold(t, codec, 0).ID
		Expect(t, owner.Refuse("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: foreign.encode()}, &notesv1.ListNoteChangesResponse{}), stale)

		invalid := Want{Code: "invalid_argument", Message: "cursor is not valid"}
		for _, token := range []string{
			"!!!",
			base64.RawURLEncoding.EncodeToString([]byte(h.ID + "|" + owner.ID + "|1|1")),
			base64.RawURLEncoding.EncodeToString([]byte(h.ID + "|" + owner.ID + "|1|1|1|1")),
			base64.RawURLEncoding.EncodeToString([]byte("family|" + owner.ID + "|1|1|1")),
			base64.RawURLEncoding.EncodeToString([]byte(h.ID + "|" + owner.ID + "|x|1|1")),
			base64.RawURLEncoding.EncodeToString([]byte(h.ID + "|" + owner.ID + "|1|1|99999999999999999")),
		} {
			Expect(t, owner.Refuse("ListNoteChanges", &notesv1.ListNoteChangesRequest{Cursor: token}, &notesv1.ListNoteChangesResponse{}), invalid)
		}
	})
}

func TestChangesPaging(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	owner := h.Owner
	var made []string
	for i := 0; i < 5; i++ {
		made = append(made, createNote(t, owner, &notesv1.CreateNoteRequest{Title: fmt.Sprintf("n%d", i)}).GetId())
	}
	page := changes(t, owner, "", 2)
	if !page.resp.GetHasMore() || len(page.resp.GetNotes())+len(page.resp.GetNotebooks()) != 2 {
		t.Fatalf("page of two: %s", page.raw)
	}
	if page.next.After >= page.next.CaughtUp {
		t.Fatalf("a partial page should keep caught_up ahead of after: %+v", page.next)
	}
	last, notes, books, _, _ := drain(t, owner, "")
	sameIDs(t, "all notes", notes, made...)
	if len(books) != 1 || last.next.After != last.next.CaughtUp {
		t.Fatalf("drained feed: books %v cursor %+v", books, last.next)
	}
	all := changes(t, owner, "", 500)
	if all.resp.GetHasMore() || len(all.resp.GetNotes()) != 5 {
		t.Fatalf("page_size 500 did not return everything")
	}
	for i := 0; i < 200; i++ {
		createNote(t, owner, &notesv1.CreateNoteRequest{Title: "bulk"})
	}
	def := changes(t, owner, "", 0)
	if !def.resp.GetHasMore() || len(def.resp.GetNotes())+len(def.resp.GetNotebooks()) != 100 {
		t.Fatalf("default page size gave %d entries", len(def.resp.GetNotes())+len(def.resp.GetNotebooks()))
	}
	capped := changes(t, owner, "", 1000)
	if !capped.resp.GetHasMore() || len(capped.resp.GetNotes())+len(capped.resp.GetNotebooks()) != 200 {
		t.Fatalf("page size 1000 gave %d entries, want the 200 cap", len(capped.resp.GetNotes())+len(capped.resp.GetNotebooks()))
	}
}

func TestChangesAudience(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, other := h.Owner, h.Members[0]
		changes(t, owner, "", 0)
		start := changes(t, other, "", 0)
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Lent"})
		share := shareNote(t, owner, note.GetId(), other, view)
		book := createNotebook(t, owner, "Lent book")
		bookShare := shareNotebook(t, owner, book.GetId(), other, view)

		seen := changes(t, other, start.resp.GetNextCursor(), 0)
		sameIDs(t, "shared note", noteIDs(seen.resp.GetNotes()), note.GetId())
		if len(seen.resp.GetNotebooks()) != 1 || seen.resp.GetNotebooks()[0].GetId() != book.GetId() {
			t.Fatalf("shared notebook missing from the feed: %s", seen.raw)
		}

		owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: share.GetId()}, &notesv1.UnshareResponse{})
		owner.Call("Unshare", &notesv1.UnshareRequest{NotebookId: book.GetId(), ShareId: bookShare.GetId()}, &notesv1.UnshareResponse{})
		lost := changes(t, other, seen.resp.GetNextCursor(), 0)
		Shape(t, lost.raw, M{"notes": L{}, "notebooks": L{}, "removedNoteIds": L{note.GetId()}, "removedNotebookIds": L{book.GetId()},
			"nextCursor": "<b64>", "hasMore": false})
		owner.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "Changed after unshare", ExpectedVersion: 0}, &notesv1.UpdateNoteResponse{})
		later := changes(t, other, lost.resp.GetNextCursor(), 0)
		Shape(t, later.raw, M{"notes": L{}, "notebooks": L{}, "removedNoteIds": L{}, "removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false})
		replayed := changes(t, other, seen.resp.GetNextCursor(), 0)
		if strings.Join(replayed.resp.GetRemovedNoteIds(), ",") != note.GetId() {
			t.Fatalf("a replayed older cursor lost the removal: %s", replayed.raw)
		}

		ownerStart := changes(t, owner, "", 0)
		owner.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &notesv1.ToggleStarResponse{})
		starred := changes(t, owner, ownerStart.resp.GetNextCursor(), 0)
		if len(starred.resp.GetNotes()) != 1 || !starred.resp.GetNotes()[0].GetStarred() {
			t.Fatalf("a star change is missing from the feed: %s", starred.raw)
		}
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		trashed := changes(t, owner, starred.resp.GetNextCursor(), 0)
		Shape(t, trashed.raw, M{"notes": L{}, "notebooks": L{}, "removedNoteIds": L{note.GetId()}, "removedNotebookIds": L{},
			"nextCursor": "<b64>", "hasMore": false})
		owner.Call("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{})
		back := changes(t, owner, trashed.resp.GetNextCursor(), 0)
		sameIDs(t, "restored", noteIDs(back.resp.GetNotes()), note.GetId())
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		owner.Call("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{})
		owner.Call("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{})
		purged := changes(t, owner, back.resp.GetNextCursor(), 0)
		Shape(t, purged.raw, M{"notes": L{}, "notebooks": L{}, "removedNoteIds": L{note.GetId()}, "removedNotebookIds": L{book.GetId()},
			"nextCursor": "<b64>", "hasMore": false})

		familyNote := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Everyone"})
		shareNote(t, owner, familyNote.GetId(), nil, edit)
		everyone := changes(t, other, later.resp.GetNextCursor(), 0)
		sameIDs(t, "family share", noteIDs(everyone.resp.GetNotes()), familyNote.GetId())
		Shape(t, everyone.raw, M{"notes": L{JNote(M{"id": familyNote.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Everyone",
			"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true,
			"shares": L{JShare(M{"subject": "SHARE_SUBJECT_FAMILY", "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})}})},
			"notebooks": L{}, "removedNoteIds": L{}, "removedNotebookIds": L{}, "nextCursor": "<b64>", "hasMore": false})
	})
}
