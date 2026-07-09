package handler

import (
	"context"
	"testing"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestTrashDeleteRestorePurge(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Bin me"})
	r.share(note.GetId(), testOther, 2)

	_, err := r.h.DeleteNote(as(testOther), connect.NewRequest(&notesv1.DeleteNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodePermissionDenied, ReasonOwnerRequired, "only the note's owner can do that")
	_, err = r.h.PurgeNote(as(testOwner), connect.NewRequest(&notesv1.PurgeNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeFailedPrecondition, ReasonNoteNotTrashed, "move the note to the trash before deleting it for good")

	live, err := r.h.RestoreNote(as(testOwner), connect.NewRequest(&notesv1.RestoreNoteRequest{NoteId: note.GetId()}))
	if got := ok(t, live, err).GetNote(); got.GetVersion() != 0 || got.GetDeletedAt() != nil {
		t.Fatalf("restoring a live note: %v", got)
	}

	if _, err := r.h.DeleteNote(as(testOwner), connect.NewRequest(&notesv1.DeleteNoteRequest{NoteId: note.GetId()})); err != nil {
		t.Fatal(err)
	}
	_, err = r.h.GetNote(as(testOwner), connect.NewRequest(&notesv1.GetNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	bin, err := r.h.ListNotes(as(testOwner), connect.NewRequest(&notesv1.ListNotesRequest{TrashedOnly: true}))
	if got := ok(t, bin, err).GetNotes(); len(got) != 1 || got[0].GetCanEdit() || got[0].GetDeletedAt() == nil || got[0].GetVersion() != 1 {
		t.Fatalf("trash = %v", got)
	}
	_, err = r.h.RestoreNote(as(testOther), connect.NewRequest(&notesv1.RestoreNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")

	restored, err := r.h.RestoreNote(as(testOwner), connect.NewRequest(&notesv1.RestoreNoteRequest{NoteId: note.GetId()}))
	if got := ok(t, restored, err).GetNote(); got.GetVersion() != 2 || got.GetDeletedAt() != nil || !got.GetCanEdit() {
		t.Fatalf("restored %v", got)
	}

	if _, err := r.h.DeleteNote(as(testOwner), connect.NewRequest(&notesv1.DeleteNoteRequest{NoteId: note.GetId()})); err != nil {
		t.Fatal(err)
	}
	if _, err := r.h.PurgeNote(as(testOwner), connect.NewRequest(&notesv1.PurgeNoteRequest{NoteId: note.GetId()})); err != nil {
		t.Fatal(err)
	}
	_, err = r.h.PurgeNote(as(testOwner), connect.NewRequest(&notesv1.PurgeNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	_, err = r.h.PurgeNote(as(testOwner), connect.NewRequest(&notesv1.PurgeNoteRequest{NoteId: "p"}))
	refused(t, err, connect.CodeInvalidArgument, "", "note_id is not a valid id")
}

func TestTrashExpiredNoteCannotBeRestored(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Old"})
	if _, err := r.pool.Exec(context.Background(),
		"UPDATE notes SET deleted_at = now() - interval '31 days' WHERE id = $1", note.GetId()); err != nil {
		t.Fatal(err)
	}
	_, err := r.h.RestoreNote(as(testOwner), connect.NewRequest(&notesv1.RestoreNoteRequest{NoteId: note.GetId()}))
	refused(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	if _, err := r.h.PurgeNote(as(testOwner), connect.NewRequest(&notesv1.PurgeNoteRequest{NoteId: note.GetId()})); err != nil {
		t.Fatalf("an expired note could not be purged: %v", err)
	}
}
