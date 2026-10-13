//go:build parity

package parity

import (
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

var (
	member = notesv1.ShareSubject_SHARE_SUBJECT_MEMBER
	family = notesv1.ShareSubject_SHARE_SUBJECT_FAMILY
)

func TestSharingNoteShares(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, alice, bob := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Secret"})

		var shared notesv1.ShareNoteResponse
		raw := owner.Call("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member, MemberUserId: " " + alice.ID + " "}, &shared)
		Shape(t, raw, M{"share": JShare(M{"memberUserId": alice.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID})})
		first := shared.GetShare()

		again := shareNote(t, owner, note.GetId(), alice, edit)
		if again.GetId() != first.GetId() || again.GetPermission() != edit {
			t.Fatalf("re-sharing to the same member made share %s with %v, want %s upgraded", again.GetId(), again.GetPermission(), first.GetId())
		}
		if !again.GetCreatedAt().AsTime().Equal(first.GetCreatedAt().AsTime().Truncate(time.Microsecond)) {
			t.Fatalf("re-share moved created_at %v -> %v", first.GetCreatedAt().AsTime(), again.GetCreatedAt().AsTime())
		}

		raw = owner.Call("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: family}, &shared)
		Shape(t, raw, M{"share": JShare(M{"subject": "SHARE_SUBJECT_FAMILY", "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID})})
		familyShare := shared.GetShare()
		if same := shareNote(t, owner, note.GetId(), nil, edit); same.GetId() != familyShare.GetId() {
			t.Fatalf("a second family share made a new row")
		}
		outsider := "123e4567-e89b-12d3-a456-426614174000"
		var loose notesv1.ShareNoteResponse
		owner.Call("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member, MemberUserId: outsider, Permission: edit}, &loose)
		if loose.GetShare().GetMemberUserId() != outsider {
			t.Fatalf("sharing with an id that is not a family member: %v", loose.GetShare())
		}

		var list notesv1.ListSharesResponse
		raw = bob.Call("ListShares", &notesv1.ListSharesRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"shares": L{
			JShare(M{"id": first.GetId(), "memberUserId": alice.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
			JShare(M{"id": familyShare.GetId(), "subject": "SHARE_SUBJECT_FAMILY", "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
			JShare(M{"memberUserId": outsider, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
		}})
		Shape(t, getNoteRaw(t, bob, note.GetId()), M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Secret", "lastEditedByUserId": owner.ID,
			"canEdit": true, "shared": true, "shares": Field(t, raw, "shares"),
		})})

		badSubject := Want{Code: "invalid_argument", Message: "subject must be MEMBER or FAMILY"}
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), MemberUserId: alice.ID}, &notesv1.ShareNoteResponse{}), badSubject)
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: "999999999", Subject: notesv1.ShareSubject(7)}, &notesv1.ShareNoteResponse{}), badSubject)
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member, MemberUserId: "alice"}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Message: "member_user_id is required when subject is MEMBER"})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Message: "member_user_id is required when subject is MEMBER"})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member, MemberUserId: owner.ID}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Reason: "already_owner", Message: "you already own this"})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: "999999999", Subject: member, MemberUserId: owner.ID}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Reason: "already_owner", Message: "you already own this"})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: family, MemberUserId: alice.ID}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Message: "member_user_id must be empty when subject is FAMILY"})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: "999999999", Subject: family}, &notesv1.ShareNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: "nope", Subject: family}, &notesv1.ShareNoteResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		Expect(t, alice.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: note.GetId(), Subject: member, MemberUserId: bob.ID}, &notesv1.ShareNoteResponse{}),
			Want{Code: "permission_denied", Reason: "owner_required", Message: "only the note's owner can share it"})
		private := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "private"})
		Expect(t, alice.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: private.GetId(), Subject: family}, &notesv1.ShareNoteResponse{}), noteNotFound)
		Expect(t, alice.Refuse("ListShares", &notesv1.ListSharesRequest{NoteId: private.GetId()}, &notesv1.ListSharesResponse{}), noteNotFound)
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: private.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: private.GetId(), Subject: family}, &notesv1.ShareNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("ListShares", &notesv1.ListSharesRequest{NoteId: private.GetId()}, &notesv1.ListSharesResponse{}), noteNotFound)
	})
}

func TestSharingUnshare(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, alice, bob := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Lent"})
		other := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Other"})
		share := shareNote(t, owner, note.GetId(), alice, edit)
		otherShare := shareNote(t, owner, other.GetId(), bob, view)
		getNote(t, alice, note.GetId())

		notFound := Want{Code: "not_found", Reason: "share_not_found", Message: "share not found"}
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: otherShare.GetId()}, &notesv1.UnshareResponse{}), notFound)
		Expect(t, alice.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: share.GetId()}, &notesv1.UnshareResponse{}), notFound)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: "999999999", ShareId: share.GetId()}, &notesv1.UnshareResponse{}), notFound)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: "999999999"}, &notesv1.UnshareResponse{}), notFound)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NotebookId: "999999999", ShareId: share.GetId()}, &notesv1.UnshareResponse{}), notFound)
		exactlyOne := Want{Code: "invalid_argument", Message: "exactly one of note_id and notebook_id is required"}
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{ShareId: share.GetId()}, &notesv1.UnshareResponse{}), exactlyOne)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), NotebookId: "1", ShareId: share.GetId()}, &notesv1.UnshareResponse{}), exactlyOne)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), NotebookId: "1", ShareId: "x"}, &notesv1.UnshareResponse{}),
			Want{Code: "invalid_argument", Message: "share_id is not a valid id"})
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: "x", ShareId: share.GetId()}, &notesv1.UnshareResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NotebookId: "x", ShareId: share.GetId()}, &notesv1.UnshareResponse{}),
			Want{Code: "invalid_argument", Message: "notebook_id is not a valid id"})

		raw := owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: share.GetId()}, &notesv1.UnshareResponse{})
		Shape(t, raw, M{})
		Expect(t, alice.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: note.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: share.GetId()}, &notesv1.UnshareResponse{}), notFound)
		got := getNote(t, owner, note.GetId())
		if got.GetShared() || len(got.GetShares()) != 0 {
			t.Fatalf("after unshare the note is shared=%v with %v", got.GetShared(), got.GetShares())
		}
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: other.GetId()}, &notesv1.DeleteNoteResponse{})
		owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: other.GetId(), ShareId: otherShare.GetId()}, &notesv1.UnshareResponse{})
	})
}

func TestSharingNotebookAccess(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 3)
		owner, editor, viewer, outsider := h.Owner, h.Members[0], h.Members[1], h.Members[2]
		book := createNotebook(t, owner, "Family recipes")
		inBook := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Borscht", NotebookId: book.GetId()})

		var shared notesv1.ShareNotebookResponse
		raw := owner.Call("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: member, MemberUserId: editor.ID, Permission: edit}, &shared)
		Shape(t, raw, M{"share": JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})})
		viewShare := shareNotebook(t, owner, book.GetId(), viewer, view)

		var list notesv1.ListSharesResponse
		raw = viewer.Call("ListShares", &notesv1.ListSharesRequest{NotebookId: book.GetId()}, &list)
		Shape(t, raw, M{"shares": L{
			JShare(M{"id": shared.GetShare().GetId(), "memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
			JShare(M{"id": viewShare.GetId(), "memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
		}})
		raw = editor.Call("ListShares", &notesv1.ListSharesRequest{NoteId: inBook.GetId()}, &list)
		Shape(t, raw, M{"shares": L{}})

		Shape(t, getNoteRaw(t, editor, inBook.GetId()), M{"note": JNote(M{
			"id": inBook.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "Borscht",
			"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true,
		})})
		Shape(t, getNoteRaw(t, viewer, inBook.GetId()), M{"note": JNote(M{
			"id": inBook.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": book.GetId(), "title": "Borscht",
			"lastEditedByUserId": owner.ID, "canEdit": false, "shared": true,
		})})
		Expect(t, outsider.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: inBook.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, outsider.Refuse("ListShares", &notesv1.ListSharesRequest{NotebookId: book.GetId()}, &notesv1.ListSharesResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})

		Expect(t, viewer.Refuse("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: inBook.GetId(), Title: "x"}, &notesv1.UpdateNoteResponse{}), viewOnly)
		Expect(t, editor.Refuse("MoveNote", &notesv1.MoveNoteRequest{NoteId: inBook.GetId()}, &notesv1.MoveNoteResponse{}), noteOwner)
		Expect(t, editor.Refuse("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: inBook.GetId()}, &notesv1.DeleteNoteResponse{}), noteOwner)
		Expect(t, editor.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: inBook.GetId(), Subject: family}, &notesv1.ShareNoteResponse{}),
			Want{Code: "permission_denied", Reason: "owner_required", Message: "only the note's owner can share it"})
		Expect(t, editor.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: family}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "permission_denied", Reason: "owner_required", Message: "only the notebook's owner can share it"})
		Expect(t, outsider.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: family}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})
		Expect(t, owner.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: "x", Subject: family}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "invalid_argument", Message: "notebook_id is not a valid id"})
		Expect(t, owner.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId()}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "invalid_argument", Message: "subject must be MEMBER or FAMILY"})
		Expect(t, owner.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: member, MemberUserId: owner.ID}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "invalid_argument", Reason: "already_owner", Message: "you already own this"})
		Expect(t, owner.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: family, MemberUserId: editor.ID}, &notesv1.ShareNotebookResponse{}),
			Want{Code: "invalid_argument", Message: "member_user_id must be empty when subject is FAMILY"})
		Expect(t, owner.Refuse("ListShares", &notesv1.ListSharesRequest{NoteId: inBook.GetId(), NotebookId: book.GetId()}, &notesv1.ListSharesResponse{}),
			Want{Code: "invalid_argument", Message: "exactly one of note_id and notebook_id is required"})

		var edited notesv1.UpdateNoteResponse
		editor.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: inBook.GetId(), Title: "Borscht v2"}, &edited)
		if edited.GetNote().GetLastEditedByUserId() != editor.ID {
			t.Fatalf("editor's update was not recorded as theirs")
		}

		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NotebookId: book.GetId(), ShareId: "999999999"}, &notesv1.UnshareResponse{}),
			Want{Code: "not_found", Reason: "share_not_found", Message: "share not found"})
		Expect(t, editor.Refuse("Unshare", &notesv1.UnshareRequest{NotebookId: book.GetId(), ShareId: viewShare.GetId()}, &notesv1.UnshareResponse{}),
			Want{Code: "not_found", Reason: "share_not_found", Message: "share not found"})
		Expect(t, owner.Refuse("Unshare", &notesv1.UnshareRequest{NoteId: inBook.GetId(), ShareId: viewShare.GetId()}, &notesv1.UnshareResponse{}),
			Want{Code: "not_found", Reason: "share_not_found", Message: "share not found"})
		owner.Call("Unshare", &notesv1.UnshareRequest{NotebookId: book.GetId(), ShareId: viewShare.GetId()}, &notesv1.UnshareResponse{})
		Expect(t, viewer.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: inBook.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
		Expect(t, viewer.Refuse("ListShares", &notesv1.ListSharesRequest{NotebookId: book.GetId()}, &notesv1.ListSharesResponse{}),
			Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"})

		shareNotebook(t, owner, book.GetId(), nil, view)
		got := getNote(t, outsider, inBook.GetId())
		if got.GetCanEdit() || !got.GetShared() {
			t.Fatalf("family view share: can_edit=%v shared=%v", got.GetCanEdit(), got.GetShared())
		}
		if !getNote(t, editor, inBook.GetId()).GetCanEdit() {
			t.Fatalf("a family view share took the editor's edit right away")
		}
	})
}

func TestSharingSharedWithMe(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, alice := h.Owner, h.Members[0]
		homeBook := home(t, owner)
		zeta := createNotebook(t, owner, "Zeta")
		alpha := createNotebook(t, owner, "alpha")
		shareNotebook(t, owner, zeta.GetId(), alice, view)
		shareNotebook(t, owner, alpha.GetId(), nil, edit)
		first := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "first", NotebookId: zeta.GetId()})
		time.Sleep(5 * time.Millisecond)
		direct := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "direct"})
		shareNote(t, owner, direct.GetId(), alice, view)
		time.Sleep(5 * time.Millisecond)
		archived := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "archived", NotebookId: alpha.GetId()})
		owner.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: archived.GetId(), Archived: true}, &notesv1.ArchiveNoteResponse{})
		trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "trashed", NotebookId: alpha.GetId()})
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: trashed.GetId()}, &notesv1.DeleteNoteResponse{})
		time.Sleep(5 * time.Millisecond)
		inHome := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "home note", NotebookId: homeBook.GetId()})
		own := createNote(t, alice, &notesv1.CreateNoteRequest{Title: "alice's own"})
		shareNote(t, alice, own.GetId(), owner, view)

		var resp notesv1.ListSharedWithMeResponse
		raw := alice.Call("ListSharedWithMe", &notesv1.ListSharedWithMeRequest{}, &resp)
		sameIDs(t, "shared notes", noteIDs(resp.GetNotes()), inHome.GetId(), direct.GetId(), first.GetId())
		var books []string
		for _, b := range resp.GetNotebooks() {
			books = append(books, b.GetId())
		}
		if homeBook.GetOwnerUserId() == owner.ID {
			sameIDs(t, "shared notebooks", books, zeta.GetId(), alpha.GetId(), homeBook.GetId())
		}
		Shape(t, raw, M{
			"notes": L{
				JNote(M{"id": inHome.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": homeBook.GetId(), "title": "home note",
					"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true}),
				JNote(M{"id": direct.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "direct", "lastEditedByUserId": owner.ID,
					"shared": true, "shares": L{JShare(M{"memberUserId": alice.ID, "grantedByUserId": owner.ID})}}),
				JNote(M{"id": first.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "notebookId": zeta.GetId(), "title": "first",
					"lastEditedByUserId": owner.ID, "shared": true}),
			},
			"notebooks": L{
				JNotebook(M{"id": zeta.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "Zeta", "noteCount": 1}),
				JNotebook(M{"id": alpha.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "alpha", "noteCount": 1}),
				JNotebook(M{"id": homeBook.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "Дім", "noteCount": 1}),
			},
		})
		alice.Call("ListSharedWithMe", &notesv1.ListSharedWithMeRequest{PageSize: 2}, &resp)
		sameIDs(t, "first page", noteIDs(resp.GetNotes()), inHome.GetId(), direct.GetId())
		if len(resp.GetNotebooks()) != 3 {
			t.Fatalf("page_size limited the notebooks too: %d", len(resp.GetNotebooks()))
		}
		owner.Call("ListSharedWithMe", &notesv1.ListSharedWithMeRequest{}, &resp)
		sameIDs(t, "owner's shared notes", noteIDs(resp.GetNotes()), own.GetId())
		if len(resp.GetNotebooks()) != 0 {
			t.Fatalf("owner sees their own notebooks as shared: %v", resp.GetNotebooks())
		}
	})
}
