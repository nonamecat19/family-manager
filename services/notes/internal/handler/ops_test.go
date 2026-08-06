package handler

import (
	"fmt"
	"strings"
	"testing"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func h3OpCheck(id, block string) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_SetChecked{SetChecked: &notesv1.SetCheckedOp{BlockId: block, Checked: true}}}
}

func h3OpTitle(id, title string) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_SetTitle{SetTitle: &notesv1.SetTitleOp{Title: title}}}
}

func h3OpUpdate(id string, block *notesv1.Block, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_UpdateBlock{UpdateBlock: &notesv1.UpdateBlockOp{Block: block, BaseRevision: base}}}
}

func TestOpsValidationMatchesJava(t *testing.T) {
	many := make([]*notesv1.NoteOp, 501)
	for i := range many {
		many[i] = h3OpCheck(fmt.Sprintf("o%d", i), "b")
	}
	opID := h3Want{connect.CodeInvalidArgument, "", "op_id is required and at most 100 characters"}
	cases := []struct {
		name string
		ops  []*notesv1.NoteOp
		want h3Want
	}{
		{"too many", many, h3Want{connect.CodeInvalidArgument, "", "a batch holds at most 500 operations"}},
		{"empty id", []*notesv1.NoteOp{h3OpCheck("", "b")}, opID},
		{"blank id", []*notesv1.NoteOp{h3OpCheck(" \t ", "b")}, opID},
		{"long id", []*notesv1.NoteOp{h3OpCheck(strings.Repeat("o", 101), "b")}, opID},
		{"long id in utf-16", []*notesv1.NoteOp{h3OpCheck(strings.Repeat("😀", 51), "b")}, opID},
		{"repeat", []*notesv1.NoteOp{h3OpCheck("a", "b"), h3OpCheck("a", "c")}, h3Want{connect.CodeInvalidArgument, "", "op_id repeats within the batch"}},
		{"blank title", []*notesv1.NoteOp{h3OpTitle("a", "  ")}, h3Want{connect.CodeInvalidArgument, ReasonTitleRequired, "a title holds 1 to 255 characters"}},
		{"long title", []*notesv1.NoteOp{h3OpTitle("a", strings.Repeat("ї", 256))}, h3Want{connect.CodeInvalidArgument, ReasonTextTooLong, "a title holds 1 to 255 characters"}},
		{"no block", []*notesv1.NoteOp{{OpId: "a", Op: &notesv1.NoteOp_InsertBlock{InsertBlock: &notesv1.InsertBlockOp{}}}}, h3Want{connect.CodeInvalidArgument, "", "block is required"}},
		{"no block id", []*notesv1.NoteOp{h3OpUpdate("a", &notesv1.Block{Text: "x"}, 0)}, h3Want{connect.CodeInvalidArgument, "", "block.id is required"}},
		{"nil update", []*notesv1.NoteOp{h3OpUpdate("a", nil, 0)}, h3Want{connect.CodeInvalidArgument, "", "block.id is required"}},
		{"no check id", []*notesv1.NoteOp{h3OpCheck("a", "")}, h3Want{connect.CodeInvalidArgument, "", "block_id is required"}},
		{"no move id", []*notesv1.NoteOp{{OpId: "a", Op: &notesv1.NoteOp_MoveBlock{MoveBlock: &notesv1.MoveBlockOp{AfterBlockId: "x"}}}}, h3Want{connect.CodeInvalidArgument, "", "block_id is required"}},
		{"no delete id", []*notesv1.NoteOp{{OpId: "a", Op: &notesv1.NoteOp_DeleteBlock{DeleteBlock: &notesv1.DeleteBlockOp{}}}}, h3Want{connect.CodeInvalidArgument, "", "block_id is required"}},
		{"no op", []*notesv1.NoteOp{{OpId: "a"}}, h3Want{connect.CodeInvalidArgument, "", "an operation is required"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := h3ValidatedOps(c.ops)
			h3Expect(t, err, c.want)
		})
	}
	ok, err := h3ValidatedOps([]*notesv1.NoteOp{h3OpTitle(strings.Repeat("t", 100), "  "+strings.Repeat("ї", 255)+"  "), h3OpCheck(" ", "b")})
	if err != nil {
		t.Fatalf("a 100 character op id, a no-break-space op id and a trimmed 255 character title were refused: %v", err)
	}
	if got := ok[0].GetSetTitle().GetTitle(); got != strings.Repeat("ї", 255) {
		t.Fatalf("title was not trimmed: %q", got)
	}
}

func TestOpsApplyAgainstPostgres(t *testing.T) {
	ctx, pool := h3Database(t)
	family := h3NewFamily(t)
	owner, editor, viewer, stranger := h3NewPerson(t, family), h3NewPerson(t, family), h3NewPerson(t, family), h3NewPerson(t, h3NewFamily(t))
	h := New(Options{Pool: pool})
	blocks := `[{"id":"a","type":"BLOCK_TYPE_TODO","text":"apples","revision":1},{"id":"b","type":"BLOCK_TYPE_TODO","text":"bread","revision":2}]`
	note := h3InsertNote(ctx, t, pool, owner, "List", blocks, "apples\nbread")
	if _, err := pool.Exec(ctx, "UPDATE notes SET revision_seq = 2 WHERE id = $1", note); err != nil {
		t.Fatal(err)
	}
	h3ShareNote(ctx, t, pool, owner, note, editor, 2)
	h3ShareNote(ctx, t, pool, owner, note, viewer, 1)
	noteID := fmt.Sprint(note)
	apply := func(p h3Person, ops ...*notesv1.NoteOp) (*notesv1.ApplyNoteOpsResponse, error) {
		resp, err := h.ApplyNoteOps(p.ctx(ctx), connect.NewRequest(&notesv1.ApplyNoteOpsRequest{NoteId: noteID, Ops: ops}))
		if err != nil {
			return nil, err
		}
		return resp.Msg, nil
	}

	_, err := apply(viewer, h3OpTitle("v", "x"))
	h3Expect(t, err, h3Want{connect.CodePermissionDenied, ReasonViewOnly, "this note is shared with you to view, not to edit"})
	_, err = apply(stranger)
	h3Expect(t, err, h3Want{connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist"})
	_, err = h.ApplyNoteOps(owner.ctx(ctx), connect.NewRequest(&notesv1.ApplyNoteOpsRequest{NoteId: "x", Ops: []*notesv1.NoteOp{h3OpCheck("a", "b")}}))
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, "", "note_id is not a valid id"})

	empty, err := apply(owner)
	if err != nil {
		t.Fatal(err)
	}
	if empty.GetNote().GetVersion() != 0 || len(empty.GetConflicts()) != 0 {
		t.Fatalf("an empty batch changed the note: %v", empty)
	}

	first, err := apply(editor, h3OpTitle("t1", "  Shopping  "), h3OpCheck("k1", "a"), h3OpUpdate("u1", &notesv1.Block{Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: "brown bread"}, 2))
	if err != nil {
		t.Fatal(err)
	}
	got := first.GetNote()
	if got.GetTitle() != "Shopping" || got.GetVersion() != 1 || got.GetLastEditedByUserId() != editor.id ||
		got.GetBlocks()[0].GetChecked() != true || got.GetBlocks()[1].GetText() != "brown bread" || got.GetTaskDone() != 1 {
		t.Fatalf("applied note: %v", got)
	}
	replay, err := apply(editor, h3OpTitle("t1", "  Shopping  "), h3OpCheck("k1", "a"), h3OpUpdate("u1", &notesv1.Block{Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: "brown bread"}, 2))
	if err != nil {
		t.Fatal(err)
	}
	if replay.GetNote().GetVersion() != 1 {
		t.Fatalf("replaying the same op ids bumped the version to %d", replay.GetNote().GetVersion())
	}
	var ops, versions, activity int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM note_ops WHERE note_id = $1", note).Scan(&ops); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM note_versions WHERE note_id = $1", note).Scan(&versions); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM note_activity WHERE note_id = $1", note).Scan(&activity); err != nil {
		t.Fatal(err)
	}
	if ops != 3 || versions != 1 || activity != 1 {
		t.Fatalf("ops=%d versions=%d activity=%d, want 3 remembered ops, one version and one activity row", ops, versions, activity)
	}

	conflict, err := apply(owner, h3OpUpdate("o1", &notesv1.Block{Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_TODO, Text: "white bread"}, 2))
	if err != nil {
		t.Fatal(err)
	}
	if len(conflict.GetConflicts()) != 1 || conflict.GetConflicts()[0].GetKind() != notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED ||
		!strings.HasPrefix(conflict.GetConflicts()[0].GetNewBlockId(), "s-") {
		t.Fatalf("concurrent edit: %v", conflict)
	}
	texts := []string{}
	for _, b := range conflict.GetNote().GetBlocks() {
		texts = append(texts, b.GetText())
	}
	if strings.Join(texts, ",") != "apples,brown bread,white bread" {
		t.Fatalf("both versions of the block were not kept: %v", texts)
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM note_versions WHERE note_id = $1", note).Scan(&versions); err != nil {
		t.Fatal(err)
	}
	if versions != 2 {
		t.Fatalf("a copy conflict stored %d versions, want 2", versions)
	}
}
