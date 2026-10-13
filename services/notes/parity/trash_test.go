//go:build parity

package parity

import (
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestTrash(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		book := createNotebook(t, owner, "Book")
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Bin me", NotebookId: book.GetId()})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)
		owner.Call("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}, &notesv1.ToggleStarResponse{})
		shares := L{
			JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
			JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
		}

		Expect(t, editor.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{}), noteOwner)
		Expect(t, viewer.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{}), noteOwner)
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: "999999999"}, &notesv1.DeleteNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{}),
			Want{Code: "failed_precondition", Reason: "note_not_trashed", Message: "move the note to the trash before deleting it for good"})
		Expect(t, editor.Refuse("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{}), noteNotFound)

		var restoredLive notesv1.RestoreNoteResponse
		raw := owner.Call("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &restoredLive)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "Bin me",
			"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true, "starred": true, "shares": shares,
		})})

		before := time.Now().Add(-2 * time.Second)
		raw = owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Shape(t, raw, M{})
		for _, u := range []*User{owner, editor, viewer} {
			Expect(t, u.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: note.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		}
		Expect(t, owner.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{}), noteNotFound)
		bin, raw := listNotes(t, owner, &notesv1.ListNotesRequest{TrashedOnly: true})
		Shape(t, raw, M{"nextPageToken": "", "notes": L{JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "Bin me",
			"version": "1", "lastEditedByUserId": owner.ID, "canEdit": false, "shared": true, "starred": true,
			"deletedAt": "<ts>", "shares": shares,
		})}})
		if at := bin.GetNotes()[0].GetDeletedAt().AsTime(); at.Before(before) || at.After(time.Now().Add(2*time.Second)) {
			t.Fatalf("deleted_at %v is not now", at)
		}
		for _, u := range []*User{editor, viewer} {
			resp, _ := listNotes(t, u, &notesv1.ListNotesRequest{TrashedOnly: true})
			if len(resp.GetNotes()) != 0 {
				t.Fatalf("a shared user sees the owner's trash")
			}
		}
		books, _ := listNotebooks(t, owner, "")
		for _, b := range books {
			if b.GetId() == book.GetId() && b.GetNoteCount() != 0 {
				t.Fatalf("a trashed note still counts in its notebook")
			}
		}

		Expect(t, editor.Refuse("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{}), noteNotFound)
		Expect(t, viewer.Refuse("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{}), noteNotFound)
		Expect(t, stranger.Refuse("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: "r"}, &notesv1.RestoreNoteResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		Expect(t, owner.Refuse("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: "p"}, &notesv1.PurgeNoteResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		Expect(t, owner.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: "x", ExpectedVersion: 1}, &notesv1.UpdateNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("ToggleStar", &notesv1.ToggleStarRequest{NoteId: note.GetId()}, &notesv1.ToggleStarResponse{}), noteNotFound)

		var restored notesv1.RestoreNoteResponse
		raw = owner.Call("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &restored)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "Bin me",
			"version": "2", "lastEditedByUserId": owner.ID, "canEdit": true, "shared": true, "starred": true, "shares": shares,
		})})
		if got := getNote(t, viewer, note.GetId()); got.GetCanEdit() || got.GetDeletedAt() != nil {
			t.Fatalf("viewer after restore: %v", got)
		}
		owner.Call("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &restored)
		if restored.GetNote().GetVersion() != 2 {
			t.Fatalf("restoring a live note bumped the version to %d", restored.GetNote().GetVersion())
		}

		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		addComment(t, owner, createNote(t, owner, &notesv1.CreateNoteRequest{Title: "kept"}).GetId(), "still here")
		raw = owner.Call("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{})
		Shape(t, raw, M{})
		Expect(t, owner.Refuse("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("PurgeNote", &notesv1.PurgeNoteRequest{NoteId: note.GetId()}, &notesv1.PurgeNoteResponse{}), noteNotFound)
		bin, _ = listNotes(t, owner, &notesv1.ListNotesRequest{TrashedOnly: true})
		if len(bin.GetNotes()) != 0 {
			t.Fatalf("a purged note is still in the trash")
		}
		Expect(t, owner.Refuse("ListShares", &notesv1.ListSharesRequest{NoteId: note.GetId()}, &notesv1.ListSharesResponse{}), noteNotFound)
	})
}

func TestTrashSharedHome(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, member := h.Owner, h.Members[0]
	homeBook := home(t, owner)
	note := createNote(t, member, &notesv1.CreateNoteRequest{Title: "member's home note", NotebookId: homeBook.GetId()})
	if !getNote(t, owner, note.GetId()).GetCanEdit() {
		t.Fatalf("the home notebook does not let the family edit")
	}
	Expect(t, owner.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{}), noteOwner)
	member.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
	Expect(t, owner.Refuse("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{}), noteNotFound)
	member.Call("RestoreNote", &notesv1.RestoreNoteRequest{NoteId: note.GetId()}, &notesv1.RestoreNoteResponse{})
}
