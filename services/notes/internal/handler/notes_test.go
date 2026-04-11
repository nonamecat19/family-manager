package handler

import (
	"context"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func (r *rig) create(user string, req *notesv1.CreateNoteRequest) *notesv1.Note {
	r.t.Helper()
	resp, err := r.h.CreateNote(as(user), connect.NewRequest(req))
	return ok(r.t, resp, err).GetNote()
}

func (r *rig) get(user, id string) *notesv1.Note {
	r.t.Helper()
	resp, err := r.h.GetNote(as(user), connect.NewRequest(&notesv1.GetNoteRequest{NoteId: id}))
	return ok(r.t, resp, err).GetNote()
}

func (r *rig) share(noteID, member string, permission int16) {
	r.t.Helper()
	if _, err := r.pool.Exec(context.Background(), `INSERT INTO shares (family_id, note_id, subject, member_user_id,
		permission, granted_by_user_id, version, created_at, updated_at)
		VALUES ($1, $2, 1, $3, $4, $5, 0, now(), now())`, testFamily, noteID, member, permission, testOwner); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) activityKinds(noteID string) []string {
	r.t.Helper()
	rows, err := r.pool.Query(context.Background(),
		"SELECT kind FROM note_activity WHERE note_id = $1 ORDER BY id", noteID)
	if err != nil {
		r.t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var kind int16
		if err := rows.Scan(&kind); err != nil {
			r.t.Fatal(err)
		}
		out = append(out, notesv1.ActivityKind(kind).String())
	}
	return out
}

func todoBlock(id, text string, checked bool) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: text, Checked: checked}
}

func paragraphBlock(id, text string) *notesv1.Block {
	return &notesv1.Block{Id: id, Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: text}
}

func TestNoteIDsFollowJavaLongValueOf(t *testing.T) {
	cases := map[string]int64{" 42 ": 42, "+7": 7, "-1": -1, "٣": 3, "\t12\n": 12}
	for raw, want := range cases {
		got, err := parseID(raw, "note_id")
		if err != nil || got != want {
			t.Fatalf("parseID(%q) = %d, %v, want %d", raw, got, err, want)
		}
	}
	for _, raw := range []string{"", "1.5", "x1", "99999999999999999999", " 12"} {
		_, err := parseID(raw, "note_id")
		refused(t, err, connect.CodeInvalidArgument, "", "note_id is not a valid id")
	}
}

func TestNoteTaskIDFollowsJavaUUID(t *testing.T) {
	got, err := javaUUID("6F9619FF-8B86-D011-B42D-00C04FC964FF")
	if err != nil || got.String() != "6f9619ff-8b86-d011-b42d-00c04fc964ff" {
		t.Fatalf("got %v %v", got, err)
	}
	if got, err := javaUUID("1-2-3-4-5"); err != nil || got.String() != "00000001-0002-0003-0004-000000000005" {
		t.Fatalf("lenient uuid: %v %v", got, err)
	}
	if _, err := javaUUID("not-a-uuid"); err == nil {
		t.Fatal("accepted not-a-uuid")
	}
}

func TestNoteCreateTitlesAndClientID(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "   ", Blocks: []*notesv1.Block{
		paragraphBlock("a", "  first line  "), paragraphBlock("b", "second"),
	}})
	if note.GetTitle() != "first line   second" || note.GetVersion() != 0 || note.GetLastEditedByUserId() != testOwner {
		t.Fatalf("created %v", note)
	}
	_, err := r.h.CreateNote(as(testOwner), connect.NewRequest(&notesv1.CreateNoteRequest{
		Blocks: []*notesv1.Block{{Id: "d", Type: notesv1.BlockType_BLOCK_TYPE_DIVIDER}},
	}))
	refused(t, err, connect.CodeInvalidArgument, ReasonTitleRequired, "a note needs a title or at least one block")
	_, err = r.h.CreateNote(as(testOwner), connect.NewRequest(&notesv1.CreateNoteRequest{Title: strings.Repeat("ї", 256)}))
	refused(t, err, connect.CodeInternal, "*", "")

	first := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "first", ClientId: "device-1"})
	again := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "other", ClientId: "device-1", NotebookId: "999"})
	if again.GetId() != first.GetId() || again.GetTitle() != "first" {
		t.Fatalf("client id replay made %v", again)
	}
	_, err = r.h.CreateNote(as(testOwner), connect.NewRequest(&notesv1.CreateNoteRequest{ClientId: strings.Repeat("c", 201)}))
	refused(t, err, connect.CodeInvalidArgument, "", "client_id is too long")
	if kinds := r.activityKinds(first.GetId()); strings.Join(kinds, ",") != "ACTIVITY_KIND_CREATED" {
		t.Fatalf("activity = %v", kinds)
	}
}

func TestNoteUpdateNoOpStillRecordsEdited(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Plan", Blocks: []*notesv1.Block{todoBlock("a", "call", false)}})
	resp, err := r.h.UpdateNote(as(testOwner), connect.NewRequest(&notesv1.UpdateNoteRequest{
		NoteId: note.GetId(), ExpectedVersion: 0, Blocks: note.GetBlocks(),
	}))
	if got := ok(t, resp, err).GetNote(); got.GetVersion() != 0 {
		t.Fatalf("a no-op update moved the version to %d", got.GetVersion())
	}
	resp, err = r.h.UpdateNote(as(testOwner), connect.NewRequest(&notesv1.UpdateNoteRequest{
		NoteId: note.GetId(), ExpectedVersion: 0, Blocks: []*notesv1.Block{todoBlock("a", "call", true)},
	}))
	if got := ok(t, resp, err).GetNote(); got.GetVersion() != 1 || got.GetTaskDone() != 1 {
		t.Fatalf("tick: %v", got)
	}
	_, err = r.h.UpdateNote(as(testOwner), connect.NewRequest(&notesv1.UpdateNoteRequest{NoteId: note.GetId(), ExpectedVersion: 0}))
	refused(t, err, connect.CodeFailedPrecondition, ReasonNoteChanged, "note version mismatch: expected 0, current 1")
	want := "ACTIVITY_KIND_CREATED,ACTIVITY_KIND_EDITED,ACTIVITY_KIND_TASK_CHECKED"
	if kinds := strings.Join(r.activityKinds(note.GetId()), ","); kinds != want {
		t.Fatalf("activity = %s, want %s", kinds, want)
	}
}

func TestNoteArchiveAnswersThePreviousVersion(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Mover"})
	resp, err := r.h.ArchiveNote(as(testOwner), connect.NewRequest(&notesv1.ArchiveNoteRequest{NoteId: note.GetId(), Archived: true}))
	archived := ok(t, resp, err).GetNote()
	if !archived.GetArchived() || archived.GetVersion() != 0 {
		t.Fatalf("archive answered %v", archived)
	}
	stored := r.get(testOwner, note.GetId())
	if stored.GetVersion() != 1 || !stored.GetUpdatedAt().AsTime().After(archived.GetUpdatedAt().AsTime()) {
		t.Fatalf("stored %v", stored)
	}
	moved, err := r.h.MoveNote(as(testOwner), connect.NewRequest(&notesv1.MoveNoteRequest{NoteId: note.GetId(), NotebookId: " "}))
	if got := ok(t, moved, err).GetNote(); got.GetVersion() != 1 {
		t.Fatalf("a move to the same place bumped the version to %d", got.GetVersion())
	}
}

func TestNoteStarIsPerUser(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Star"})
	r.share(note.GetId(), testOther, 1)
	resp, err := r.h.ToggleStar(as(testOther), connect.NewRequest(&notesv1.ToggleStarRequest{NoteId: note.GetId(), Starred: true}))
	if got := ok(t, resp, err).GetNote(); !got.GetStarred() || got.GetCanEdit() || got.GetVersion() != 0 {
		t.Fatalf("viewer star: %v", got)
	}
	if r.get(testOwner, note.GetId()).GetStarred() {
		t.Fatal("the viewer's star shows for the owner")
	}
	var flag bool
	if err := r.pool.QueryRow(context.Background(), "SELECT starred FROM notes WHERE id = $1", note.GetId()).Scan(&flag); err != nil || flag {
		t.Fatalf("a viewer's star set the owner flag: %v %v", flag, err)
	}
}

func TestNoteLinkBlockTask(t *testing.T) {
	r := newRig(t)
	note := r.create(testOwner, &notesv1.CreateNoteRequest{Title: "Tasks", Blocks: []*notesv1.Block{
		todoBlock("t", "buy milk", false), paragraphBlock("p", "words"),
	}})
	resp, err := r.h.LinkBlockTask(as(testOwner), connect.NewRequest(&notesv1.LinkBlockTaskRequest{
		NoteId: note.GetId(), BlockId: "t", TaskId: "6F9619FF-8B86-D011-B42D-00C04FC964FF",
	}))
	linked := ok(t, resp, err)
	if linked.GetTaskId() != "6f9619ff-8b86-d011-b42d-00c04fc964ff" || linked.GetNote().GetVersion() != 1 {
		t.Fatalf("link: %v", linked)
	}
	_, err = r.h.LinkBlockTask(as(testOwner), connect.NewRequest(&notesv1.LinkBlockTaskRequest{
		NoteId: "x", BlockId: "t", TaskId: "bad",
	}))
	refused(t, err, connect.CodeInvalidArgument, "", "task_id is not a uuid")
	_, err = r.h.LinkBlockTask(as(testOwner), connect.NewRequest(&notesv1.LinkBlockTaskRequest{
		NoteId: note.GetId(), BlockId: "p", TaskId: "123e4567-e89b-12d3-a456-426614174000",
	}))
	refused(t, err, connect.CodeInvalidArgument, "", "only a checklist item can become a task")
}

func TestNoteListFiltersAndPaging(t *testing.T) {
	r := newRig(t)
	var ids []string
	for _, title := range []string{"delta", "alpha", "charlie"} {
		ids = append(ids, r.create(testOwner, &notesv1.CreateNoteRequest{Title: title}).GetId())
		time.Sleep(2 * time.Millisecond)
	}
	theirs := r.create(testOther, &notesv1.CreateNoteRequest{Title: "theirs"})
	r.share(theirs.GetId(), testOwner, 1)
	list := func(req *notesv1.ListNotesRequest) *notesv1.ListNotesResponse {
		t.Helper()
		resp, err := r.h.ListNotes(as(testOwner), connect.NewRequest(req))
		return ok(t, resp, err)
	}
	shared := list(&notesv1.ListNotesRequest{SharedOnly: true})
	if len(shared.GetNotes()) != 1 || shared.GetNotes()[0].GetId() != theirs.GetId() {
		t.Fatalf("shared only = %v", shared.GetNotes())
	}
	first := list(&notesv1.ListNotesRequest{Sort: notesv1.NoteSort_NOTE_SORT_TITLE, PageSize: 2, InboxOnly: true})
	if len(first.GetNotes()) != 2 || first.GetNotes()[0].GetId() != ids[1] || first.GetNextPageToken() == "" {
		t.Fatalf("first page = %v", first)
	}
	second := list(&notesv1.ListNotesRequest{Sort: notesv1.NoteSort_NOTE_SORT_TITLE, PageSize: 2, InboxOnly: true, PageToken: first.GetNextPageToken()})
	if len(second.GetNotes()) != 1 || second.GetNotes()[0].GetId() != ids[0] || second.GetNextPageToken() != "" {
		t.Fatalf("second page = %v", second)
	}
	_, err := r.h.ListNotes(as(testOwner), connect.NewRequest(&notesv1.ListNotesRequest{PageToken: first.GetNextPageToken()}))
	refused(t, err, connect.CodeInvalidArgument, "", "page_token is not valid")
}
