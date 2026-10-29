//go:build parity

package parity

import (
	"fmt"
	"strings"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func opTitle(id, title string, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_SetTitle{SetTitle: &notesv1.SetTitleOp{Title: title, BaseRevision: base}}}
}

func opInsert(id string, block *notesv1.Block, after string) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_InsertBlock{InsertBlock: &notesv1.InsertBlockOp{Block: block, AfterBlockId: after}}}
}

func opUpdate(id string, block *notesv1.Block, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_UpdateBlock{UpdateBlock: &notesv1.UpdateBlockOp{Block: block, BaseRevision: base}}}
}

func opCheck(id, block string, checked bool) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_SetChecked{SetChecked: &notesv1.SetCheckedOp{BlockId: block, Checked: checked}}}
}

func opMove(id, block, after string) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_MoveBlock{MoveBlock: &notesv1.MoveBlockOp{BlockId: block, AfterBlockId: after}}}
}

func opDelete(id, block string, base int32) *notesv1.NoteOp {
	return &notesv1.NoteOp{OpId: id, Op: &notesv1.NoteOp_DeleteBlock{DeleteBlock: &notesv1.DeleteBlockOp{BlockId: block, BaseRevision: base}}}
}

func apply(t *testing.T, u *User, noteID string, ops ...*notesv1.NoteOp) (*notesv1.ApplyNoteOpsResponse, []byte) {
	t.Helper()
	var resp notesv1.ApplyNoteOpsResponse
	raw := u.Call("ApplyNoteOps", &notesv1.ApplyNoteOpsRequest{NoteId: noteID, Ops: ops}, &resp)
	return &resp, raw
}

func blockTexts(n *notesv1.Note) string {
	out := make([]string, len(n.GetBlocks()))
	for i, b := range n.GetBlocks() {
		out[i] = fmt.Sprintf("%s=%s@%d", b.GetId(), b.GetText(), b.GetRevision())
	}
	return strings.Join(out, " ")
}

func TestOpsValidation(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, viewer := h.Owner, h.Members[0]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Ops"})
		shareNote(t, owner, note.GetId(), viewer, view)
		refuse := func(u *User, noteID string, ops []*notesv1.NoteOp, want Want) {
			t.Helper()
			Expect(t, u.Refuse("ApplyNoteOps", &notesv1.ApplyNoteOpsRequest{NoteId: noteID, Ops: ops}, &notesv1.ApplyNoteOpsResponse{}), want)
		}
		many := make([]*notesv1.NoteOp, 501)
		for i := range many {
			many[i] = opCheck(fmt.Sprintf("o%d", i), "b", true)
		}
		refuse(owner, "x", many, Want{Code: "invalid_argument", Message: "a batch holds at most 500 operations"})
		opID := Want{Code: "invalid_argument", Message: "op_id is required and at most 100 characters"}
		refuse(owner, "x", []*notesv1.NoteOp{opCheck("", "b", true)}, opID)
		refuse(owner, "x", []*notesv1.NoteOp{opCheck("   ", "b", true)}, opID)
		refuse(owner, "x", []*notesv1.NoteOp{opCheck(strings.Repeat("o", 101), "b", true)}, opID)
		refuse(owner, "x", []*notesv1.NoteOp{opCheck("a", "b", true), opCheck("a", "b", false)},
			Want{Code: "invalid_argument", Message: "op_id repeats within the batch"})
		refuse(owner, "x", []*notesv1.NoteOp{opTitle("a", "  ", 0)},
			Want{Code: "invalid_argument", Reason: "title_required", Message: "a title holds 1 to 255 characters"})
		refuse(owner, "x", []*notesv1.NoteOp{opTitle("a", strings.Repeat("ї", 256), 0)},
			Want{Code: "invalid_argument", Reason: "text_too_long", Params: map[string]string{"field": "title", "max": "255"}, Message: "a title holds 1 to 255 characters"})
		refuse(owner, "x", []*notesv1.NoteOp{opInsert("a", nil, "")}, Want{Code: "invalid_argument", Message: "block is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opUpdate("a", &notesv1.Block{Text: "x"}, 0)}, Want{Code: "invalid_argument", Message: "block.id is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opUpdate("a", nil, 0)}, Want{Code: "invalid_argument", Message: "block.id is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opCheck("a", "", true)}, Want{Code: "invalid_argument", Message: "block_id is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opMove("a", "", "x")}, Want{Code: "invalid_argument", Message: "block_id is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opDelete("a", "", 0)}, Want{Code: "invalid_argument", Message: "block_id is required"})
		refuse(owner, "x", []*notesv1.NoteOp{{OpId: "a"}}, Want{Code: "invalid_argument", Message: "an operation is required"})
		refuse(owner, "x", []*notesv1.NoteOp{opCheck("a", "b", true)}, Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		refuse(owner, "999999999", nil, noteNotFound)
		refuse(viewer, note.GetId(), []*notesv1.NoteOp{opTitle("a", "x", 0)}, viewOnly)
		refuse(viewer, note.GetId(), nil, viewOnly)
		stranger := NewHousehold(t, codec, 0).Owner
		refuse(stranger, note.GetId(), nil, noteNotFound)

		resp, raw := apply(t, owner, note.GetId())
		Shape(t, raw, M{"conflicts": L{}, "note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Ops", "lastEditedByUserId": owner.ID,
			"canEdit": true, "shared": true, "shares": L{JShare(M{"memberUserId": viewer.ID, "grantedByUserId": owner.ID})},
		})})
		_ = resp
		ok := make([]*notesv1.NoteOp, 500)
		for i := range ok {
			ok[i] = opCheck(fmt.Sprintf("p%d", i), "missing", true)
		}
		apply(t, owner, note.GetId(), ok...)
		apply(t, owner, note.GetId(), opTitle(strings.Repeat("t", 100), "  "+strings.Repeat("ї", 255)+"  ", 0))
		if got := getNote(t, owner, note.GetId()); len([]rune(got.GetTitle())) != 255 {
			t.Fatalf("a trimmed 255 character title came back as %d", len([]rune(got.GetTitle())))
		}
	})
}

func TestOpsApply(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, editor := h.Owner, h.Members[0]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "List", Blocks: []*notesv1.Block{
			todo("a", "apples", false), todo("b", "bread", false), paragraph("c", "notes"),
		}})
		shareNote(t, owner, note.GetId(), editor, edit)

		resp, raw := apply(t, editor, note.GetId(),
			opTitle("t1", "  Shopping  ", 0),
			opInsert("i1", todo("d", "dates", false), "a"),
			opUpdate("u1", todo("b", "brown bread", false), 2),
			opCheck("k1", "a", true),
			opMove("m1", "c", ""),
			opDelete("d1", "d", 5),
		)
		Shape(t, raw, M{"conflicts": L{}, "note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Shopping", "version": "1",
			"lastEditedByUserId": editor.ID, "canEdit": true, "shared": true, "taskTotal": 2, "taskDone": 1,
			"preview": "notes apples brown bread", "titleRevision": 4,
			"shares": L{JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})},
			"blocks": L{
				JBlock(M{"id": "c", "text": "notes", "revision": 3}),
				JBlock(M{"id": "a", "type": "BLOCK_TYPE_TODO", "text": "apples", "checked": true, "revision": 1}),
				JBlock(M{"id": "b", "type": "BLOCK_TYPE_TODO", "text": "brown bread", "revision": 6}),
			},
		})})
		v1 := resp.GetNote()

		again, raw2 := apply(t, editor, note.GetId(),
			opTitle("t1", "  Shopping  ", 0),
			opInsert("i1", todo("d", "dates", false), "a"),
			opUpdate("u1", todo("b", "brown bread", false), 2),
			opCheck("k1", "a", true),
			opMove("m1", "c", ""),
			opDelete("d1", "d", 5),
		)
		if again.GetNote().GetVersion() != v1.GetVersion() || blockTexts(again.GetNote()) != blockTexts(v1) || len(again.GetConflicts()) != 0 {
			t.Fatalf("replaying the same op ids changed the note:\n%s\n%s", raw, raw2)
		}

		resp, raw = apply(t, owner, note.GetId(),
			opUpdate("o1", todo("b", "white bread", false), 2),
			opTitle("o2", "Groceries", 0),
			opDelete("o3", "a", 0),
			opInsert("o4", paragraph("c", "clash"), ""),
			opInsert("o5", paragraph("", "no id"), "b"),
			opUpdate("o6", paragraph("gone", "came back"), 3),
		)
		conflicts := resp.GetConflicts()
		if len(conflicts) != 6 {
			t.Fatalf("conflicts = %v\n%s", conflicts, raw)
		}
		n := resp.GetNote()
		copyOf := func(kind notesv1.NoteConflictKind) *notesv1.NoteConflict {
			for _, c := range conflicts {
				if c.GetKind() == kind {
					return c
				}
			}
			t.Fatalf("no %v conflict in %s", kind, raw)
			return nil
		}
		blockCopy := copyOf(notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED)
		titleCopy := copyOf(notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_TITLE_COPIED)
		renamed := copyOf(notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_RENAMED)
		var renamedEmpty *notesv1.NoteConflict
		for _, c := range conflicts {
			if c.GetKind() == notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_RENAMED && c.GetOpId() == "o5" {
				renamedEmpty = c
			}
		}
		fresh := map[string]bool{}
		for _, id := range []string{blockCopy.GetNewBlockId(), titleCopy.GetNewBlockId(), renamed.GetNewBlockId(), renamedEmpty.GetNewBlockId()} {
			if !patterns["<sid>"].MatchString(id) || fresh[id] {
				t.Fatalf("new block id %q is not a fresh s-<uuid>", id)
			}
			fresh[id] = true
		}
		Shape(t, raw, M{
			"conflicts": L{
				JConflict(M{"opId": "o1", "kind": "NOTE_CONFLICT_KIND_BLOCK_COPIED", "blockId": "b", "newBlockId": blockCopy.GetNewBlockId()}),
				JConflict(M{"opId": "o2", "kind": "NOTE_CONFLICT_KIND_TITLE_COPIED", "blockId": "", "newBlockId": titleCopy.GetNewBlockId()}),
				JConflict(M{"opId": "o3", "kind": "NOTE_CONFLICT_KIND_DELETE_IGNORED", "blockId": "a", "newBlockId": ""}),
				JConflict(M{"opId": "o4", "kind": "NOTE_CONFLICT_KIND_BLOCK_RENAMED", "blockId": "c", "newBlockId": renamed.GetNewBlockId()}),
				JConflict(M{"opId": "o5", "kind": "NOTE_CONFLICT_KIND_BLOCK_RENAMED", "blockId": "", "newBlockId": renamedEmpty.GetNewBlockId()}),
				JConflict(M{"opId": "o6", "kind": "NOTE_CONFLICT_KIND_BLOCK_RESTORED", "blockId": "gone", "newBlockId": ""}),
			},
			"note": JNote(M{
				"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Shopping", "version": "2",
				"lastEditedByUserId": owner.ID, "canEdit": true, "shared": true, "taskTotal": 3, "taskDone": 1,
				"preview": "clash Groceries notes apples brown bread no id white bread came back", "titleRevision": 4,
				"shares": L{JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})},
				"blocks": L{
					JBlock(M{"id": renamed.GetNewBlockId(), "text": "clash", "revision": 9}),
					JBlock(M{"id": titleCopy.GetNewBlockId(), "text": "Groceries", "revision": 8, "conflictAuthorUserId": owner.ID, "conflictOfTitle": true}),
					JBlock(M{"id": "c", "text": "notes", "revision": 3}),
					JBlock(M{"id": "a", "type": "BLOCK_TYPE_TODO", "text": "apples", "checked": true, "revision": 1}),
					JBlock(M{"id": "b", "type": "BLOCK_TYPE_TODO", "text": "brown bread", "revision": 6}),
					JBlock(M{"id": renamedEmpty.GetNewBlockId(), "text": "no id", "revision": 10}),
					JBlock(M{"id": blockCopy.GetNewBlockId(), "type": "BLOCK_TYPE_TODO", "text": "white bread", "revision": 7,
						"conflictOfBlockId": "b", "conflictAuthorUserId": owner.ID}),
					JBlock(M{"id": "gone", "text": "came back", "revision": 11}),
				},
			}),
		})
		replay, replayRaw := apply(t, owner, note.GetId(),
			opUpdate("o1", todo("b", "white bread", false), 2),
			opTitle("o2", "Groceries", 0),
			opDelete("o3", "a", 0),
			opInsert("o4", paragraph("c", "clash"), ""),
			opInsert("o5", paragraph("", "no id"), "b"),
			opUpdate("o6", paragraph("gone", "came back"), 3),
		)
		if replay.GetNote().GetVersion() != n.GetVersion() || blockTexts(replay.GetNote()) != blockTexts(n) {
			t.Fatalf("a replay with conflicts changed the note:\n%s\n%s", raw, replayRaw)
		}
		if err := match("$.conflicts", Field(t, raw, "conflicts"), Field(t, replayRaw, "conflicts")); err != nil {
			t.Fatalf("a replay reported different conflicts: %v", err)
		}

	})
}

func TestOpsRestoreAndActivity(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, editor := h.Owner, h.Members[0]
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Restore", Blocks: []*notesv1.Block{paragraph("x", "keep"), todo("t", "task", false)}})
	shareNote(t, owner, note.GetId(), editor, edit)
	apply(t, owner, note.GetId(), opDelete("x1", "x", 1))
	resp, raw := apply(t, editor, note.GetId(), opUpdate("x2", paragraph("x", "edited elsewhere"), 1))
	Shape(t, raw, M{
		"conflicts": L{JConflict(M{"opId": "x2", "kind": "NOTE_CONFLICT_KIND_BLOCK_RESTORED", "blockId": "x"})},
		"note": JNote(M{
			"id": note.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "title": "Restore", "version": "2",
			"lastEditedByUserId": editor.ID, "canEdit": true, "shared": true, "taskTotal": 1, "preview": "edited elsewhere task",
			"shares": L{JShare(M{"memberUserId": editor.ID, "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner.ID})},
			"blocks": L{JBlock(M{"id": "x", "text": "edited elsewhere", "revision": 3}), JBlock(M{"id": "t", "type": "BLOCK_TYPE_TODO", "text": "task", "revision": 2})},
		}),
	})
	_ = resp
	apply(t, editor, note.GetId(), opCheck("c1", "t", true))
	apply(t, editor, note.GetId(), opCheck("c2", "t", true))
	activity, _ := listActivity(t, owner, note.GetId(), 0)
	if got := kinds(activity); got != "TASK_CHECKED:task, EDITED:, EDITED:, SHARED:"+editor.ID+", CREATED:" {
		t.Fatalf("activity = %s", got)
	}
	versions, _ := listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
	if len(versions.GetVersions()) != 2 {
		t.Fatalf("ops stored %d versions, want one per editor inside the interval", len(versions.GetVersions()))
	}
	apply(t, editor, note.GetId(), opUpdate("c3", paragraph("x", "edited twice"), 3))
	versions, _ = listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
	if len(versions.GetVersions()) != 2 {
		t.Fatalf("a second edit by the same editor inside ten minutes stored another version (%d)", len(versions.GetVersions()))
	}
	apply(t, owner, note.GetId(), opUpdate("c4", paragraph("x", "conflicting copy"), 1))
	versions, _ = listVersions(t, owner, &notesv1.ListNoteVersionsRequest{NoteId: note.GetId()})
	if len(versions.GetVersions()) != 3 {
		t.Fatalf("a copy conflict did not store the replaced state (%d versions)", len(versions.GetVersions()))
	}
}
