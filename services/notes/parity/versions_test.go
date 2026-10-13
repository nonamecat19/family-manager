//go:build parity

package parity

import (
	"strconv"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func listVersions(t *testing.T, u *User, req *notesv1.ListNoteVersionsRequest) (*notesv1.ListNoteVersionsResponse, []byte) {
	t.Helper()
	var resp notesv1.ListNoteVersionsResponse
	raw := u.Call("ListNoteVersions", req, &resp)
	return &resp, raw
}

func updateNote(t *testing.T, u *User, noteID, title string, blocks ...*notesv1.Block) *notesv1.Note {
	t.Helper()
	current := getNote(t, u, noteID)
	var resp notesv1.UpdateNoteResponse
	u.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: noteID, Title: title, Blocks: blocks, ExpectedVersion: current.GetVersion()}, &resp)
	return resp.GetNote()
}

func TestVersions(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Draft 1", Blocks: []*notesv1.Block{paragraph("p", "one")}})

		resp, raw := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
		Shape(t, raw, M{"versions": L{}, "nextPageToken": ""})
		Expect(t, editor.Refuse("ListNoteVersions", &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}, &notesv1.ListNoteVersionsResponse{}), noteNotFound)

		updateNote(t, owner, note.GetId(), "Draft 2", paragraph("p", "two"))
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)
		updateNote(t, editor, note.GetId(), "Draft 3", paragraph("p", "three"), todo("t", "task", true))
		updateNote(t, editor, note.GetId(), "Draft 3", paragraph("p", "three"), todo("t", "task", true))
		updateNote(t, owner, note.GetId(), "Draft 4", paragraph("p", "four"))

		Expect(t, viewer.Refuse("ListNoteVersions", &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}, &notesv1.ListNoteVersionsResponse{}), viewOnly)
		resp, raw = listVersions(t, editor, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
		if len(resp.GetVersions()) != 3 {
			t.Fatalf("three content changes stored %d versions", len(resp.GetVersions()))
		}
		v := resp.GetVersions()
		Shape(t, raw, M{"nextPageToken": "", "versions": L{
			JVersion(M{"id": v[0].GetId(), "noteId": note.GetId(), "authorUserId": editor.ID, "title": "Draft 3", "preview": "three task"}),
			JVersion(M{"id": v[1].GetId(), "noteId": note.GetId(), "authorUserId": owner.ID, "title": "Draft 2", "preview": "two"}),
			JVersion(M{"id": v[2].GetId(), "noteId": note.GetId(), "authorUserId": owner.ID, "title": "Draft 1", "preview": "one"}),
		}})

		page, raw := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageSize: 2})
		if len(page.GetVersions()) != 2 || page.GetNextPageToken() != v[1].GetId() {
			t.Fatalf("page of two: %s", raw)
		}
		page, raw = listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageSize: 2, PageToken: page.GetNextPageToken()})
		if len(page.GetVersions()) != 1 || page.GetVersions()[0].GetId() != v[2].GetId() || page.GetNextPageToken() != "" {
			t.Fatalf("second page: %s", raw)
		}
		page, _ = listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageSize: 3})
		if page.GetNextPageToken() != "" {
			t.Fatalf("an exact last page carries a token")
		}
		page, _ = listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageToken: " " + v[0].GetId() + " "})
		if len(page.GetVersions()) != 2 {
			t.Fatalf("a padded page token gave %d versions", len(page.GetVersions()))
		}
		Expect(t, owner.Refuse("ListNoteVersions", &notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageToken: "abc"}, &notesv1.ListNoteVersionsResponse{}),
			Want{Code: "invalid_argument", Message: "page_token is not a valid id"})

		var one notesv1.GetNoteVersionResponse
		raw = editor.Call("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: v[0].GetId()}, &one)
		Shape(t, raw, M{"version": JVersion(M{
			"id": v[0].GetId(), "noteId": note.GetId(), "authorUserId": editor.ID, "title": "Draft 3", "preview": "three task",
			"blocks": L{
				JBlock(M{"id": "p", "text": "three", "revision": 4}),
				JBlock(M{"id": "t", "type": "BLOCK_TYPE_TODO", "text": "task", "checked": true, "revision": 5}),
			},
		})})
		versionMissing := Want{Code: "not_found", Reason: "note_version_not_found", Message: "that version does not exist"}
		other := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Other"})
		Expect(t, owner.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: other.GetId(), VersionId: v[0].GetId()}, &notesv1.GetNoteVersionResponse{}), versionMissing)
		Expect(t, owner.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: "999999999"}, &notesv1.GetNoteVersionResponse{}), versionMissing)
		Expect(t, owner.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: "v1"}, &notesv1.GetNoteVersionResponse{}),
			Want{Code: "invalid_argument", Message: "version_id is not a valid id"})
		Expect(t, viewer.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: v[0].GetId()}, &notesv1.GetNoteVersionResponse{}), viewOnly)
		Expect(t, viewer.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: "x"}, &notesv1.GetNoteVersionResponse{}), viewOnly)
		Expect(t, viewer.Refuse("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: v[0].GetId()}, &notesv1.RestoreNoteVersionResponse{}), viewOnly)
		Expect(t, owner.Refuse("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: other.GetId(), VersionId: v[0].GetId()}, &notesv1.RestoreNoteVersionResponse{}), versionMissing)
		Expect(t, owner.Refuse("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: ""}, &notesv1.RestoreNoteVersionResponse{}),
			Want{Code: "invalid_argument", Message: "version_id is not a valid id"})
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("GetNoteVersion", &notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: v[0].GetId()}, &notesv1.GetNoteVersionResponse{}), noteNotFound)

		before := getNote(t, owner, note.GetId())
		var restored notesv1.RestoreNoteVersionResponse
		raw = editor.Call("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: v[1].GetId()}, &restored)
		Shape(t, raw, M{"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Draft 2",
			"version": strconv.FormatInt(before.GetVersion()+1, 10), "lastEditedByUserId": editor.ID, "canEdit": true, "shared": true,
			"preview": "two", "titleRevision": 10,
			"shares": L{
				JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID}),
				JShare(M{"memberUserId": viewer.ID, "permission": "SHARE_PERMISSION_VIEW", "grantedByUserId": owner.ID}),
			},
			"blocks": L{JBlock(M{"id": "p", "text": "two", "revision": 9})},
		})})
		after, _ := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
		if len(after.GetVersions()) != 4 || after.GetVersions()[0].GetTitle() != "Draft 4" || after.GetVersions()[0].GetAuthorUserId() != owner.ID {
			t.Fatalf("restore did not keep the replaced state as a version: %v", after.GetVersions())
		}
		raw = owner.Call("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: v[1].GetId()}, &restored)
		again, _ := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
		if len(again.GetVersions()) != 5 || again.GetVersions()[0].GetTitle() != "Draft 2" {
			t.Fatalf("a repeated restore stored %d versions, the newest titled %q", len(again.GetVersions()), again.GetVersions()[0].GetTitle())
		}
		if restored.GetNote().GetVersion() != before.GetVersion()+2 {
			t.Fatalf("a second restore by another member moved the note version to %d, want two past the first", restored.GetNote().GetVersion())
		}
		activity, _ := listActivity(t, owner, note.GetId(), 2)
		if kinds(activity) != "EDITED:, EDITED:" || activity[0].GetActorUserId() != owner.ID || activity[1].GetActorUserId() != editor.ID {
			t.Fatalf("restore activity = %s", kinds(activity))
		}

		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("ListNoteVersions", &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}, &notesv1.ListNoteVersionsResponse{}), noteNotFound)
		Expect(t, owner.Refuse("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: v[0].GetId()}, &notesv1.RestoreNoteVersionResponse{}), noteNotFound)
	})
}

func TestVersionsKeepMarksOnRestore(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, other := h.Owner, h.Members[0]
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Marks", Blocks: []*notesv1.Block{
		{Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: "bold",
			Formatting: &notesv1.Formatting{Marks: []*notesv1.Mark{{Type: notesv1.MarkType_MARK_TYPE_BOLD, Start: 0, End: 4}}}},
		todo("t", "linked", false),
	}})
	owner.Call("LinkBlockTask", &notesv1.LinkBlockTaskRequest{NoteId: note.GetId(), BlockId: "t", TaskId: "123e4567-e89b-12d3-a456-426614174000"}, &notesv1.LinkBlockTaskResponse{})
	shareNote(t, owner, note.GetId(), other, edit)
	updateNote(t, other, note.GetId(), "Plain", paragraph("b", "plain"))
	versions, _ := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
	if len(versions.GetVersions()) != 1 {
		t.Fatalf("want one version, got %d", len(versions.GetVersions()))
	}
	var restored notesv1.RestoreNoteVersionResponse
	raw := owner.Call("RestoreNoteVersion", &notesv1.RestoreNoteVersionRequest{NoteId: note.GetId(), VersionId: versions.GetVersions()[0].GetId()}, &restored)
	Shape(t, raw, M{"note": JNote(M{
		"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Marks", "version": "3",
		"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true, "taskTotal": 1, "preview": "bold linked",
		"titleRevision": 7,
		"shares":        L{JShare(M{"memberUserId": other.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})},
		"blocks": L{
			JBlock(M{"id": "b", "text": "bold", "revision": 5, "formatting": M{"marks": L{M{"type": "MARK_TYPE_BOLD", "start": 0, "end": 4, "url": ""}}}}),
			JBlock(M{"id": "t", "type": "BLOCK_TYPE_TODO", "text": "linked", "revision": 6, "taskId": "123e4567-e89b-12d3-a456-426614174000"}),
		},
	})})
}
