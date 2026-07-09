package handler

import (
	"testing"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func (r *rig) update(user, noteID, title string, blocks ...*notesv1.Block) *notesv1.Note {
	r.t.Helper()
	current := r.get(user, noteID)
	resp, err := r.h.UpdateNote(as(user), connect.NewRequest(&notesv1.UpdateNoteRequest{
		NoteId: noteID, Title: title, Blocks: blocks, ExpectedVersion: current.GetVersion(),
	}))
	return ok(r.t, resp, err).GetNote()
}

func TestVersionListGetRestore(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Draft 1", Blocks: []*notesv1.Block{paragraphBlock("p", "one")}})
	r.update(testOwner, note.GetId(), "Draft 2", paragraphBlock("p", "two"))
	r.share(note.GetId(), testOther, 2)
	r.update(testOther, note.GetId(), "Draft 3", paragraphBlock("p", "three"))
	r.update(testOther, note.GetId(), "Draft 3", paragraphBlock("p", "three"))
	r.update(testOwner, note.GetId(), "Draft 4", paragraphBlock("p", "four"))

	list, err := r.h.ListNoteVersions(as(testOther), connect.NewRequest(&notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}))
	versions := ok(t, list, err).GetVersions()
	if len(versions) != 3 || versions[0].GetTitle() != "Draft 3" || versions[0].GetAuthorUserId() != testOther ||
		versions[2].GetTitle() != "Draft 1" || len(versions[0].GetBlocks()) != 0 {
		t.Fatalf("versions = %v", versions)
	}
	page, err := r.h.ListNoteVersions(as(testOwner), connect.NewRequest(&notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageSize: 2}))
	if got := ok(t, page, err); len(got.GetVersions()) != 2 || got.GetNextPageToken() != versions[1].GetId() {
		t.Fatalf("page = %v", got)
	}
	_, err = r.h.ListNoteVersions(as(testOwner), connect.NewRequest(&notesv1.ListNoteVersionsRequest{NoteId: note.GetId(), PageToken: "abc"}))
	refused(t, err, connect.CodeInvalidArgument, "", "page_token is not a valid id")

	one, err := r.h.GetNoteVersion(as(testOwner), connect.NewRequest(&notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: versions[0].GetId()}))
	if got := ok(t, one, err).GetVersion(); len(got.GetBlocks()) != 1 || got.GetBlocks()[0].GetText() != "three" {
		t.Fatalf("version = %v", got)
	}
	_, err = r.h.GetNoteVersion(as(testOwner), connect.NewRequest(&notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: "999999"}))
	refused(t, err, connect.CodeNotFound, ReasonNoteVersionNotFound, "that version does not exist")

	before := r.get(testOwner, note.GetId())
	restored, err := r.h.RestoreNoteVersion(as(testOther), connect.NewRequest(&notesv1.RestoreNoteVersionRequest{
		NoteId: note.GetId(), VersionId: versions[1].GetId(),
	}))
	got := ok(t, restored, err).GetNote()
	if got.GetTitle() != "Draft 2" || got.GetVersion() != before.GetVersion()+1 || got.GetLastEditedByUserId() != testOther {
		t.Fatalf("restored %v", got)
	}
	after, err := r.h.ListNoteVersions(as(testOwner), connect.NewRequest(&notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}))
	if got := ok(t, after, err).GetVersions(); len(got) != 4 || got[0].GetTitle() != "Draft 4" {
		t.Fatalf("after restore = %v", got)
	}
}

func TestVersionNeedsEditAccess(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "View"})
	_, err := r.h.ListNoteVersions(as(testOther), connect.NewRequest(&notesv1.ListNoteVersionsRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	r.share(note.GetId(), testOther, 1)
	_, err = r.h.GetNoteVersion(as(testOther), connect.NewRequest(&notesv1.GetNoteVersionRequest{NoteId: note.GetId(), VersionId: "x"}))
	refused(t, err, connect.CodePermissionDenied, ReasonViewOnly, "this note is shared with you to view, not to edit")
}
