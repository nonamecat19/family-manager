//go:build parity

package parity

import (
	"encoding/base64"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func createNote(t *testing.T, u *User, req *notesv1.CreateNoteRequest) *notesv1.Note {
	t.Helper()
	var resp notesv1.CreateNoteResponse
	u.Call("CreateNote", req, &resp)
	return resp.GetNote()
}

func getNote(t *testing.T, u *User, id string) *notesv1.Note {
	t.Helper()
	var resp notesv1.GetNoteResponse
	u.Call("GetNote", &notesv1.GetNoteRequest{NoteId: id}, &resp)
	return resp.GetNote()
}

func getNoteRaw(t *testing.T, u *User, id string) []byte {
	t.Helper()
	return u.Call("GetNote", &notesv1.GetNoteRequest{NoteId: id}, &notesv1.GetNoteResponse{})
}

func shareNote(t *testing.T, owner *User, noteID string, member *User, permission notesv1.SharePermission) *notesv1.Share {
	t.Helper()
	req := &notesv1.ShareNoteRequest{NoteId: noteID, Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY, Permission: permission}
	if member != nil {
		req.Subject = notesv1.ShareSubject_SHARE_SUBJECT_MEMBER
		req.MemberUserId = member.ID
	}
	var resp notesv1.ShareNoteResponse
	owner.Call("ShareNote", req, &resp)
	return resp.GetShare()
}

func shareNotebook(t *testing.T, owner *User, notebookID string, member *User, permission notesv1.SharePermission) *notesv1.Share {
	t.Helper()
	req := &notesv1.ShareNotebookRequest{NotebookId: notebookID, Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY, Permission: permission}
	if member != nil {
		req.Subject = notesv1.ShareSubject_SHARE_SUBJECT_MEMBER
		req.MemberUserId = member.ID
	}
	var resp notesv1.ShareNotebookResponse
	owner.Call("ShareNotebook", req, &resp)
	return resp.GetShare()
}

func listNotes(t *testing.T, u *User, req *notesv1.ListNotesRequest) (*notesv1.ListNotesResponse, []byte) {
	t.Helper()
	var resp notesv1.ListNotesResponse
	raw := u.Call("ListNotes", req, &resp)
	return &resp, raw
}

func noteIDs(notes []*notesv1.Note) []string {
	out := make([]string, len(notes))
	for i, n := range notes {
		out[i] = n.GetId()
	}
	return out
}

func sameIDs(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("%s = %v, want %v", what, got, want)
	}
}

var (
	view = notesv1.SharePermission_SHARE_PERMISSION_VIEW
	edit = notesv1.SharePermission_SHARE_PERMISSION_EDIT
)

func paragraph(id, text string) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text}
}

func todo(id, text string, checked bool) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: text, Checked: checked}
}

var (
	noteNotFound = Want{Code: "not_found", Reason: "note_not_found", Message: "that note does not exist"}
	viewOnly     = Want{Code: "permission_denied", Reason: "view_only", Message: "this note is shared with you to view, not to edit"}
	noteOwner    = Want{Code: "permission_denied", Reason: "owner_required", Message: "only the note's owner can do that"}
)

func TestNotesCreate(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner := h.Owner

		var created notesv1.CreateNoteResponse
		raw := owner.Call("CreateNote", &notesv1.CreateNoteRequest{
			Title: "  Shopping  ",
			Blocks: []*notesv1.Block{
				todo("t1", "milk", false),
				todo("", "bread", true),
				{Id: "t1", Type: notesv1.BlockType_BLOCK_TYPE_QUOTE, Text: "dup id", Revision: 99, TaskId: "x", ConflictOfBlockId: "q"},
				{Id: "c", Type: notesv1.BlockType_BLOCK_TYPE_CODE, Text: "x := 1", Language: "go"},
				{Id: "d", Type: notesv1.BlockType_BLOCK_TYPE_DIVIDER},
				{Id: "l", Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: "link here",
					Formatting: &notesv1.Formatting{Marks: []*notesv1.Mark{{Type: notesv1.MarkType_MARK_TYPE_LINK, Start: 0, End: 4, Url: "https://example.com"}}}},
			},
		}, &created)
		note := created.GetNote()
		Shape(t, raw, M{"note": JNote(M{
			"familyId": h.ID, "ownerUserId": owner.ID, "title": "Shopping", "lastEditedByUserId": owner.ID,
			"canEdit": true, "taskTotal": 2, "taskDone": 1, "preview": "milk bread dup id x := 1 link here",
			"blocks": L{
				JBlock(M{"id": "t1", "type": "BLOCK_TYPE_TODO", "text": "milk", "revision": 1}),
				JBlock(M{"type": "BLOCK_TYPE_TODO", "text": "bread", "checked": true, "revision": 2}),
				JBlock(M{"type": "BLOCK_TYPE_QUOTE", "text": "dup id", "revision": 3}),
				JBlock(M{"id": "c", "type": "BLOCK_TYPE_CODE", "text": "x := 1", "language": "go", "revision": 4}),
				JBlock(M{"id": "d", "type": "BLOCK_TYPE_DIVIDER", "revision": 5}),
				JBlock(M{"id": "l", "text": "link here", "revision": 6, "formatting": M{"marks": L{
					M{"type": "MARK_TYPE_LINK", "start": 0, "end": 4, "url": "https://example.com"}}}}),
			},
		})})
		Shape(t, getNoteRaw(t, owner, note.GetId()), M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Shopping", "lastEditedByUserId": owner.ID,
			"canEdit": true, "taskTotal": 2, "taskDone": 1, "preview": "milk bread dup id x := 1 link here",
			"blocks": Decode(t, raw).(map[string]any)["note"].(map[string]any)["blocks"].([]any),
		})})

		fromBlocks := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "   ", Blocks: []*notesv1.Block{
			paragraph("a", "  first line  "), paragraph("b", "second"),
		}})
		if fromBlocks.GetTitle() != "first line   second" && fromBlocks.GetTitle() != "first line second" {
			t.Logf("title from blocks = %q", fromBlocks.GetTitle())
		}
		Shape(t, getNoteRaw(t, owner, fromBlocks.GetId()), M{"note": JNote(M{
			"id": fromBlocks.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": fromBlocks.GetTitle(),
			"lastEditedByUserId": owner.ID, "canEdit": true, "preview": fromBlocks.GetPreview(),
			"blocks": L{JBlock(M{"id": "a", "text": "  first line  ", "revision": 1}), JBlock(M{"id": "b", "text": "second", "revision": 2})},
		})})
		if fromBlocks.GetTitle() != "first line   second" {
			t.Fatalf("title from blocks = %q, want the preview %q", fromBlocks.GetTitle(), "first line   second")
		}
		long := createNote(t, owner, &notesv1.CreateNoteRequest{Blocks: []*notesv1.Block{paragraph("a", strings.Repeat("ab", 100))}})
		if want := strings.Repeat("ab", 59) + "a…"; long.GetTitle() != want || long.GetPreview() != want {
			t.Fatalf("long title/preview = %q / %q, want %q", long.GetTitle(), long.GetPreview(), want)
		}

		for _, req := range []*notesv1.CreateNoteRequest{
			{},
			{Title: "  "},
			{Blocks: []*notesv1.Block{paragraph("a", "   ")}},
			{Blocks: []*notesv1.Block{{Id: "d", Type: notesv1.BlockType_BLOCK_TYPE_DIVIDER}}},
		} {
			Expect(t, owner.Refuse("CreateNote", req, &notesv1.CreateNoteResponse{}),
				Want{Code: "invalid_argument", Reason: "title_required", Message: "a note needs a title or at least one block"})
		}
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: strings.Repeat("ї", 256)}, &notesv1.CreateNoteResponse{}), Want{Code: "internal"})
		if got := createNote(t, owner, &notesv1.CreateNoteRequest{Title: strings.Repeat("ї", 255)}); len([]rune(got.GetTitle())) != 255 {
			t.Fatalf("a 255 character title came back as %d", len([]rune(got.GetTitle())))
		}
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "x", NotebookId: "999999999"}, &notesv1.CreateNoteResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "x", NotebookId: "x1"}, &notesv1.CreateNoteResponse{}),
			Want{Code: "invalid_argument", Message: "notebook_id is not a valid id"})
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{NotebookId: "x1"}, &notesv1.CreateNoteResponse{}),
			Want{Code: "invalid_argument", Reason: "title_required", Message: "a note needs a title or at least one block"})
	})
}

func TestNotesCreateInNotebooks(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		book := createNotebook(t, owner, "Shared book")
		shareNotebook(t, owner, book.GetId(), editor, edit)
		shareNotebook(t, owner, book.GetId(), viewer, view)

		Expect(t, viewer.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "x", NotebookId: book.GetId()}, &notesv1.CreateNoteResponse{}),
			Want{Code: "permission_denied", Reason: "view_only", Message: "this notebook is shared with you to view, not to add notes to"})
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "x", NotebookId: book.GetId()}, &notesv1.CreateNoteResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})

		var created notesv1.CreateNoteResponse
		raw := editor.Call("CreateNote", &notesv1.CreateNoteRequest{Title: "editor note", NotebookId: book.GetId()}, &created)
		Shape(t, raw, M{"note": JNote(M{
			"familyId": h.ID, "ownerUserId": editor.ID, "notebookId": book.GetId(), "title": "editor note",
			"lastEditedByUserId": editor.ID, "canEdit": true,
		})})
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: created.GetNote().GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, viewer.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: created.GetNote().GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)

		ownNote := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "owner note", NotebookId: book.GetId()})
		Shape(t, getNoteRaw(t, editor, ownNote.GetId()), M{"note": JNote(M{
			"id": ownNote.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "owner note",
			"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true,
		})})
		Shape(t, getNoteRaw(t, viewer, ownNote.GetId()), M{"note": JNote(M{
			"id": ownNote.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "owner note",
			"lastEditedByUserId": owner.ID, "canEdit": false, "shared": true,
		})})

		homeBook := home(t, viewer)
		inHome := createNote(t, viewer, &notesv1.CreateNoteRequest{Title: "for everyone", NotebookId: homeBook.GetId()})
		for _, u := range []*User{owner, editor} {
			got := getNote(t, u, inHome.GetId())
			if !got.GetCanEdit() || !got.GetShared() || len(got.GetShares()) != 0 {
				t.Fatalf("home note as seen by another member: can_edit=%v shared=%v shares=%v", got.GetCanEdit(), got.GetShared(), got.GetShares())
			}
		}
	})
}

func TestNotesClientID(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, member := h.Owner, h.Members[0]
		first := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "first", ClientId: "device-note-1"})
		again := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "different", ClientId: "device-note-1", NotebookId: "999999999"})
		if again.GetId() != first.GetId() || again.GetTitle() != "first" {
			t.Fatalf("a repeated client_id created %s %q, want the first note %s", again.GetId(), again.GetTitle(), first.GetId())
		}
		theirs := createNote(t, member, &notesv1.CreateNoteRequest{Title: "theirs", ClientId: "device-note-1"})
		if theirs.GetId() == first.GetId() {
			t.Fatalf("client_id is shared across users")
		}
		blank := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "blank id", ClientId: "   "})
		blank2 := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "blank id", ClientId: "   "})
		if blank.GetId() == blank2.GetId() {
			t.Fatalf("a blank client_id deduplicated notes")
		}
		createNote(t, owner, &notesv1.CreateNoteRequest{Title: "max", ClientId: strings.Repeat("c", 200)})
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{Title: "x", ClientId: strings.Repeat("c", 201)}, &notesv1.CreateNoteResponse{}),
			Want{Code: "invalid_argument", Message: "client_id is too long"})
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{ClientId: strings.Repeat("c", 201)}, &notesv1.CreateNoteResponse{}),
			Want{Code: "invalid_argument", Message: "client_id is too long"})
		Expect(t, owner.Refuse("CreateNote", &notesv1.CreateNoteRequest{ClientId: "fresh-empty"}, &notesv1.CreateNoteResponse{}),
			Want{Code: "invalid_argument", Reason: "title_required", Message: "a note needs a title or at least one block"})
		if again := createNote(t, owner, &notesv1.CreateNoteRequest{ClientId: "device-note-1"}); again.GetId() != first.GetId() {
			t.Fatalf("a replay with no title did not return the stored note")
		}

		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: first.GetId()}, &notesv1.DeleteNoteResponse{})
		trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "after trash", ClientId: "device-note-1"})
		if trashed.GetId() != first.GetId() || trashed.GetDeletedAt() == nil || trashed.GetCanEdit() {
			t.Fatalf("replay of a trashed note: id %s deleted_at %v can_edit %v", trashed.GetId(), trashed.GetDeletedAt(), trashed.GetCanEdit())
		}

		var wg sync.WaitGroup
		ids := make([]string, 6)
		for i := range ids {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				var resp notesv1.CreateNoteResponse
				_, rerr, err := owner.Notes().Invoke(NotesService, "CreateNote",
					&notesv1.CreateNoteRequest{Title: fmt.Sprintf("race %d", i), ClientId: "race-1"}, &resp)
				if err != nil || rerr != nil {
					t.Errorf("concurrent CreateNote: %v %v", err, rerr)
					return
				}
				ids[i] = resp.GetNote().GetId()
			}(i)
		}
		wg.Wait()
		for _, id := range ids {
			if id != ids[0] {
				t.Fatalf("concurrent creates with one client_id made %v", ids)
			}
		}
	})
}

func TestNotesGet(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, member := h.Owner, h.Members[0]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "private"})
		Expect(t, member.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: note.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: "999999999"}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: "-1"}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: "1.5"}, &notesv1.GetNoteResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: "99999999999999999999"}, &notesv1.GetNoteResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		if got := getNote(t, owner, " "+note.GetId()+" "); got.GetId() != note.GetId() {
			t.Fatalf("a padded id did not resolve")
		}
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: note.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: note.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
	})
}

func TestNotesUpdate(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Plan", Blocks: []*notesv1.Block{todo("a", "call", false)}})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)

		var updated notesv1.UpdateNoteResponse
		raw := editor.Call("UpdateNote", &notesv1.UpdateNoteRequest{
			NoteId: note.GetId(), Title: "  ", ExpectedVersion: 0,
			Blocks: []*notesv1.Block{todo("a", "call", true), paragraph("", "more")},
		}, &updated)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Plan", "version": "1",
			"lastEditedByUserId": editor.ID, "canEdit": true, "shared": true, "taskTotal": 1, "taskDone": 1,
			"preview": "call more",
			"blocks": L{
				JBlock(M{"id": "a", "type": "BLOCK_TYPE_TODO", "text": "call", "checked": true, "revision": 1}),
				JBlock(M{"text": "more", "revision": 2}),
			},
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
		})})

		Expect(t, owner.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 0}, &notesv1.UpdateNoteResponse{}),
			Want{Code: "failed_precondition", Reason: "note_changed", Message: "note version mismatch: expected 0, current 1"})
		Expect(t, owner.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 7}, &notesv1.UpdateNoteResponse{}),
			Want{Code: "failed_precondition", Reason: "note_changed", Message: "note version mismatch: expected 7, current 1"})
		Expect(t, viewer.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 1}, &notesv1.UpdateNoteResponse{}), viewOnly)
		Expect(t, viewer.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 9}, &notesv1.UpdateNoteResponse{}), viewOnly)
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x"}, &notesv1.UpdateNoteResponse{}), noteNotFound)

		same := getNote(t, owner, note.GetId())
		var unchanged notesv1.UpdateNoteResponse
		owner.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), ExpectedVersion: 1, Blocks: same.GetBlocks()}, &unchanged)
		if unchanged.GetNote().GetVersion() != 1 {
			t.Fatalf("an update that changes nothing moved the version to %d", unchanged.GetNote().GetVersion())
		}
		var renamed notesv1.UpdateNoteResponse
		owner.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: " Plan B ", ExpectedVersion: 1}, &renamed)
		got := renamed.GetNote()
		if got.GetTitle() != "Plan B" || got.GetVersion() != 2 || got.GetTitleRevision() != 3 || len(got.GetBlocks()) != 0 || got.GetLastEditedByUserId() != owner.ID {
			t.Fatalf("rename and clear: title %q version %d title_revision %d blocks %d editor %s",
				got.GetTitle(), got.GetVersion(), got.GetTitleRevision(), len(got.GetBlocks()), got.GetLastEditedByUserId())
		}
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 3}, &notesv1.UpdateNoteResponse{}), noteNotFound)
	})
}

func TestNotesMoveArchiveStar(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Mover"})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)
		mine := createNotebook(t, owner, "Mine")
		theirs := createNotebook(t, editor, "Theirs")
		viewBook := createNotebook(t, editor, "View only")
		shareNotebook(t, editor, viewBook.GetId(), owner, view)
		editBook := createNotebook(t, editor, "Editable")
		shareNotebook(t, editor, editBook.GetId(), owner, edit)

		var moved notesv1.MoveNoteResponse
		raw := owner.Call("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: mine.GetId()}, &moved)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": mine.GetId(), "title": "Mover",
			"version": "1", "lastEditedByUserId": owner.ID, "canEdit": true, "shared": true,
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
		})})
		Expect(t, editor.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId()}, &notesv1.MoveNoteResponse{}), noteOwner)
		Expect(t, viewer.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId()}, &notesv1.MoveNoteResponse{}), noteOwner)
		Expect(t, owner.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: theirs.GetId()}, &notesv1.MoveNoteResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})
		Expect(t, owner.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: viewBook.GetId()}, &notesv1.MoveNoteResponse{}),
			Want{Code: "permission_denied", Reason: "view_only", Message: "this notebook is shared with you to view, not to add notes to"})
		owner.Call("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: editBook.GetId()}, &moved)
		if moved.GetNote().GetNotebookId() != editBook.GetId() || moved.GetNote().GetVersion() != 2 {
			t.Fatalf("move into a shared edit notebook: %v", moved.GetNote())
		}
		owner.Call("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: editBook.GetId()}, &moved)
		if moved.GetNote().GetVersion() != 2 {
			t.Fatalf("a move to the same notebook bumped the version to %d", moved.GetNote().GetVersion())
		}
		owner.Call("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: "  "}, &moved)
		if moved.GetNote().GetNotebookId() != "" || moved.GetNote().GetVersion() != 3 {
			t.Fatalf("move to the inbox: %v", moved.GetNote())
		}

		var archived notesv1.ArchiveNoteResponse
		raw = editor.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId(), Archived: true}, &archived)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Mover", "archived": true,
			"version": "3", "lastEditedByUserId": owner.ID, "canEdit": true, "shared": true,
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
		})})
		stored := getNote(t, owner, note.GetId())
		if stored.GetVersion() != 4 || !stored.GetArchived() {
			t.Fatalf("after archive the stored note is v%d archived=%v, want v4 archived", stored.GetVersion(), stored.GetArchived())
		}
		if !stored.GetUpdatedAt().AsTime().After(archived.GetNote().GetUpdatedAt().AsTime()) {
			t.Fatalf("ArchiveNote answered the stored updated_at %v, want the one from before the archive", stored.GetUpdatedAt().AsTime())
		}
		editor.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId(), Archived: true}, &archived)
		if archived.GetNote().GetVersion() != 4 || getNote(t, owner, note.GetId()).GetVersion() != 4 {
			t.Fatalf("archiving an archived note bumped the version to %d", archived.GetNote().GetVersion())
		}
		Expect(t, viewer.Refuse("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId()}, &notesv1.ArchiveNoteResponse{}), viewOnly)
		if got := getNote(t, viewer, note.GetId()); !got.GetArchived() {
			t.Fatalf("an archived note is not archived for the viewer")
		}
		owner.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId(), Archived: false}, &archived)
		if archived.GetNote().GetArchived() || archived.GetNote().GetVersion() != 4 || getNote(t, owner, note.GetId()).GetVersion() != 5 {
			t.Fatalf("unarchive answered v%d archived=%v, want v4 (pre-flush) and stored v5", archived.GetNote().GetVersion(), archived.GetNote().GetArchived())
		}

		var starred notesv1.ToggleStarResponse
		raw = viewer.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &starred)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Mover", "starred": true,
			"version": "5", "lastEditedByUserId": owner.ID, "canEdit": false, "shared": true,
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
		})})
		if getNote(t, owner, note.GetId()).GetStarred() || getNote(t, editor, note.GetId()).GetStarred() {
			t.Fatalf("a viewer's star shows for other users")
		}
		owner.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &starred)
		owner.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &starred)
		if !starred.GetNote().GetStarred() || starred.GetNote().GetVersion() != 5 {
			t.Fatalf("owner star: starred %v version %d", starred.GetNote().GetStarred(), starred.GetNote().GetVersion())
		}
		viewer.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: false}, &starred)
		if starred.GetNote().GetStarred() || !getNote(t, owner, note.GetId()).GetStarred() {
			t.Fatalf("unstarring for the viewer changed the owner's star")
		}
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId()}, &notesv1.MoveNoteResponse{}), noteNotFound)
		Expect(t, stranger.Refuse("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId()}, &notesv1.ArchiveNoteResponse{}), noteNotFound)
		Expect(t, stranger.Refuse("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &notesv1.ToggleStarResponse{}), noteNotFound)
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: note.GetId()}, &notesv1.MoveNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: note.GetId()}, &notesv1.ArchiveNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId()}, &notesv1.ToggleStarResponse{}), noteNotFound)
	})
}

func TestNotesListFilters(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, member := h.Owner, h.Members[0]
		book := createNotebook(t, owner, "Filed")
		inbox := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "inbox"})
		filed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "filed", NotebookId: book.GetId()})
		archived := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "archived"})
		owner.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: archived.GetId(), Archived: true}, &notesv1.ArchiveNoteResponse{})
		trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "trashed"})
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: trashed.GetId()}, &notesv1.DeleteNoteResponse{})
		star := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "starred"})
		owner.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: star.GetId(), Starred: true}, &notesv1.ToggleStarResponse{})
		theirs := createNote(t, member, &notesv1.CreateNoteRequest{Title: "theirs"})
		shareNote(t, member, theirs.GetId(), owner, view)
		hidden := createNote(t, member, &notesv1.CreateNoteRequest{Title: "hidden"})
		_ = hidden

		ids := func(req *notesv1.ListNotesRequest) []string {
			t.Helper()
			resp, _ := listNotes(t, owner, req)
			return noteIDs(resp.GetNotes())
		}
		sameIDs(t, "default", ids(&notesv1.ListNotesRequest{}), theirs.GetId(), star.GetId(), filed.GetId(), inbox.GetId())
		sameIDs(t, "notebook", ids(&notesv1.ListNotesRequest{NotebookId: book.GetId()}), filed.GetId())
		sameIDs(t, "inbox", ids(&notesv1.ListNotesRequest{InboxOnly: true}), star.GetId(), inbox.GetId())
		sameIDs(t, "starred", ids(&notesv1.ListNotesRequest{StarredOnly: true}), star.GetId())
		sameIDs(t, "shared", ids(&notesv1.ListNotesRequest{SharedOnly: true}), theirs.GetId())
		sameIDs(t, "include archived", ids(&notesv1.ListNotesRequest{IncludeArchived: true}),
			theirs.GetId(), star.GetId(), archived.GetId(), filed.GetId(), inbox.GetId())
		sameIDs(t, "archived only", ids(&notesv1.ListNotesRequest{ArchivedOnly: true}), archived.GetId())
		sameIDs(t, "archived only wins", ids(&notesv1.ListNotesRequest{ArchivedOnly: true, IncludeArchived: true}), archived.GetId())
		sameIDs(t, "trash", ids(&notesv1.ListNotesRequest{TrashedOnly: true}), trashed.GetId())
		sameIDs(t, "trash ignores archived_only", ids(&notesv1.ListNotesRequest{TrashedOnly: true, ArchivedOnly: true}), trashed.GetId())
		sameIDs(t, "trash ignores shared_only", ids(&notesv1.ListNotesRequest{TrashedOnly: true, SharedOnly: true}), trashed.GetId())
		sameIDs(t, "trash and inbox", ids(&notesv1.ListNotesRequest{TrashedOnly: true, InboxOnly: true}), trashed.GetId())
		sameIDs(t, "trash and starred", ids(&notesv1.ListNotesRequest{TrashedOnly: true, StarredOnly: true}))
		sameIDs(t, "notebook and inbox", ids(&notesv1.ListNotesRequest{NotebookId: book.GetId(), InboxOnly: true}))
		sameIDs(t, "unknown notebook", ids(&notesv1.ListNotesRequest{NotebookId: "999999999"}))
		Expect(t, owner.Refuse("ListNotes", &notesv1.ListNotesRequest{NotebookId: "x"}, &notesv1.ListNotesResponse{}),
			Want{Code: "invalid_argument", Message: "notebook_id is not a valid id"})
		resp, raw := listNotes(t, owner, &notesv1.ListNotesRequest{TrashedOnly: true})
		Shape(t, raw, M{"nextPageToken": "", "notes": L{JNote(M{
			"id": trashed.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "trashed", "version": "1",
			"lastEditedByUserId": owner.ID, "canEdit": false, "deletedAt": "<ts>",
		})}})
		_ = resp
		_, raw = listNotes(t, owner, &notesv1.ListNotesRequest{StarredOnly: true})
		Shape(t, raw, M{"nextPageToken": "", "notes": L{JNote(M{
			"id": star.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "starred", "starred": true,
			"lastEditedByUserId": owner.ID, "canEdit": true,
		})}})
		memberSees, _ := listNotes(t, member, &notesv1.ListNotesRequest{TrashedOnly: true})
		if len(memberSees.GetNotes()) != 0 {
			t.Fatalf("member sees the owner's trash")
		}
	})
}

func decodeToken(t *testing.T, token string) []string {
	t.Helper()
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		t.Fatalf("page token %q is not unpadded base64url: %v", token, err)
	}
	parts := strings.SplitN(string(raw), ":", 3)
	if len(parts) != 3 {
		t.Fatalf("page token %q decodes to %q", token, raw)
	}
	value, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		t.Fatalf("page token value %q: %v", parts[2], err)
	}
	parts[2] = string(value)
	return parts
}

func TestNotesListPaging(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 0)
		owner := h.Owner
		titles := []string{"delta", "alpha", "Charlie", "bravo", "alpha"}
		var created []*notesv1.Note
		for _, title := range titles {
			created = append(created, createNote(t, owner, &notesv1.CreateNoteRequest{Title: title}))
			time.Sleep(5 * time.Millisecond)
		}
		walk := func(sort notesv1.NoteSort, size int32) ([]string, []string) {
			t.Helper()
			var ids, tokens []string
			token := ""
			for i := 0; i < 10; i++ {
				resp, _ := listNotes(t, owner, &notesv1.ListNotesRequest{Sort: sort, PageSize: size, PageToken: token})
				ids = append(ids, noteIDs(resp.GetNotes())...)
				token = resp.GetNextPageToken()
				if token == "" {
					return ids, tokens
				}
				tokens = append(tokens, token)
			}
			t.Fatalf("paging did not end")
			return nil, nil
		}
		newest := []string{created[4].GetId(), created[3].GetId(), created[2].GetId(), created[1].GetId(), created[0].GetId()}
		ids, tokens := walk(notesv1.NoteSort_NOTE_SORT_UNSPECIFIED, 2)
		sameIDs(t, "updated", ids, newest...)
		if len(tokens) != 2 {
			t.Fatalf("five notes in pages of two gave %d tokens", len(tokens))
		}
		parts := decodeToken(t, tokens[0])
		if parts[0] != "1" || parts[1] != created[3].GetId() {
			t.Fatalf("updated token parts = %v", parts)
		}
		at, err := time.Parse(time.RFC3339Nano, parts[2])
		if err != nil || !at.Equal(getNote(t, owner, created[3].GetId()).GetUpdatedAt().AsTime()) {
			t.Fatalf("updated token value %q is not the note's updated_at (%v)", parts[2], err)
		}
		ids, _ = walk(notesv1.NoteSort_NOTE_SORT_UPDATED, 3)
		sameIDs(t, "updated explicit", ids, newest...)
		ids, tokens = walk(notesv1.NoteSort_NOTE_SORT_CREATED, 4)
		sameIDs(t, "created", ids, newest...)
		if parts := decodeToken(t, tokens[0]); parts[0] != "2" || parts[1] != created[1].GetId() {
			t.Fatalf("created token parts = %v", parts)
		}
		ids, tokens = walk(notesv1.NoteSort_NOTE_SORT_TITLE, 2)
		sameIDs(t, "title", ids, created[2].GetId(), created[1].GetId(), created[4].GetId(), created[3].GetId(), created[0].GetId())
		if parts := decodeToken(t, tokens[0]); parts[0] != "3" || parts[1] != created[1].GetId() || parts[2] != "alpha" {
			t.Fatalf("title token parts = %v", parts)
		}
		resp, raw := listNotes(t, owner, &notesv1.ListNotesRequest{Sort: notesv1.NoteSort_NOTE_SORT_TITLE, PageSize: 5})
		if resp.GetNextPageToken() != "" {
			t.Fatalf("an exact last page carries a token")
		}
		Shape(t, raw, M{"notes": "<any>", "nextPageToken": ""})
		all, _ := listNotes(t, owner, &notesv1.ListNotesRequest{PageSize: -3})
		if len(all.GetNotes()) != 5 || all.GetNextPageToken() != "" {
			t.Fatalf("a negative page size did not fall back to the default")
		}

		invalid := Want{Code: "invalid_argument", Message: "page_token is not valid"}
		for _, token := range []string{
			"!!!",
			base64.RawURLEncoding.EncodeToString([]byte("1:2")),
			base64.RawURLEncoding.EncodeToString([]byte("9:2:" + base64.RawURLEncoding.EncodeToString([]byte("x")))),
			base64.RawURLEncoding.EncodeToString([]byte("1:x:" + base64.RawURLEncoding.EncodeToString([]byte("2026-01-01T00:00:00Z")))),
			base64.RawURLEncoding.EncodeToString([]byte("1:2:" + base64.RawURLEncoding.EncodeToString([]byte("yesterday")))),
			tokens[0],
		} {
			Expect(t, owner.Refuse("ListNotes", &notesv1.ListNotesRequest{PageToken: token}, &notesv1.ListNotesResponse{}), invalid)
		}
		Expect(t, owner.Refuse("ListNotes", &notesv1.ListNotesRequest{Sort: notesv1.NoteSort_NOTE_SORT_CREATED, PageToken: tokens[0]}, &notesv1.ListNotesResponse{}), invalid)
		crafted := base64.RawURLEncoding.EncodeToString([]byte("1:" + created[2].GetId() + ":" +
			base64.RawURLEncoding.EncodeToString([]byte(getNote(t, owner, created[2].GetId()).GetUpdatedAt().AsTime().Format(time.RFC3339Nano)))))
		after, _ := listNotes(t, owner, &notesv1.ListNotesRequest{PageToken: crafted})
		sameIDs(t, "after a crafted token", noteIDs(after.GetNotes()), created[1].GetId(), created[0].GetId())
		zero := base64.RawURLEncoding.EncodeToString([]byte("0:999999999:" + base64.RawURLEncoding.EncodeToString([]byte("2999-01-01T00:00:00Z"))))
		Expect(t, owner.Refuse("ListNotes", &notesv1.ListNotesRequest{PageToken: zero}, &notesv1.ListNotesResponse{}), invalid)
	})
}

func TestNotesLinkBlockTask(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Tasks", Blocks: []*notesv1.Block{
			todo("t", "buy milk", false), paragraph("p", "words"),
		}})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)
		task := "6F9619FF-8B86-D011-B42D-00C04FC964FF"
		var linked notesv1.LinkBlockTaskResponse
		raw := editor.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: task}, &linked)
		Shape(t, raw, M{"taskId": strings.ToLower(task), "note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Tasks", "version": "1",
			"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true, "taskTotal": 1, "preview": "buy milk words",
			"blocks": L{
				JBlock(M{"id": "t", "type": "BLOCK_TYPE_TODO", "text": "buy milk", "revision": 1, "taskId": strings.ToLower(task)}),
				JBlock(M{"id": "p", "text": "words", "revision": 2}),
			},
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
		})})
		other := "123e4567-e89b-12d3-a456-426614174000"
		owner.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other}, &linked)
		if linked.GetTaskId() != strings.ToLower(task) || linked.GetNote().GetVersion() != 1 {
			t.Fatalf("a second link replaced the task without replaces_task_id: %s v%d", linked.GetTaskId(), linked.GetNote().GetVersion())
		}
		owner.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other, ReplacesTaskId: "wrong"}, &linked)
		if linked.GetTaskId() != strings.ToLower(task) {
			t.Fatalf("a wrong replaces_task_id replaced the task")
		}
		owner.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other, ReplacesTaskId: strings.ToLower(task)}, &linked)
		if linked.GetTaskId() != other || linked.GetNote().GetVersion() != 2 || linked.GetNote().GetBlocks()[0].GetTaskId() != other {
			t.Fatalf("replace: task %s version %d", linked.GetTaskId(), linked.GetNote().GetVersion())
		}
		owner.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other, ReplacesTaskId: other}, &linked)
		if linked.GetNote().GetVersion() != 2 {
			t.Fatalf("relinking the same task bumped the version to %d", linked.GetNote().GetVersion())
		}

		Expect(t, viewer.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other}, &notesv1.LinkBlockTaskResponse{}), viewOnly)
		Expect(t, owner.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "nope", TaskId: other}, &notesv1.LinkBlockTaskResponse{}),
			Want{Code: "not_found", Message: "that block does not exist"})
		Expect(t, owner.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "p", TaskId: other}, &notesv1.LinkBlockTaskResponse{}),
			Want{Code: "invalid_argument", Message: "only a checklist item can become a task"})
		Expect(t, owner.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: "not-a-uuid"}, &notesv1.LinkBlockTaskResponse{}),
			Want{Code: "invalid_argument", Message: "task_id is not a uuid"})
		Expect(t, owner.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: "x", BlockId: "t", TaskId: "bad"}, &notesv1.LinkBlockTaskResponse{}),
			Want{Code: "invalid_argument", Message: "task_id is not a uuid"})
		Expect(t, owner.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: "x", BlockId: "t", TaskId: other}, &notesv1.LinkBlockTaskResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: other}, &notesv1.LinkBlockTaskResponse{}), noteNotFound)
	})
}
