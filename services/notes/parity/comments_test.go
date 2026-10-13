//go:build parity

package parity

import (
	"strings"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func addComment(t *testing.T, u *User, noteID, body string) *notesv1.Comment {
	t.Helper()
	var resp notesv1.AddCommentResponse
	u.Call("AddComment", &notesv1.AddCommentRequest{NoteId: noteID, Body: body}, &resp)
	return resp.GetComment()
}

func listActivity(t *testing.T, u *User, noteID string, limit int32) ([]*notesv1.Activity, []byte) {
	t.Helper()
	var resp notesv1.ListActivityResponse
	raw := u.Call("ListActivity", &notesv1.ListActivityRequest{NoteId: noteID, Limit: limit}, &resp)
	return resp.GetActivity(), raw
}

func kinds(activity []*notesv1.Activity) string {
	out := make([]string, len(activity))
	for i, a := range activity {
		out[i] = strings.TrimPrefix(a.GetKind().String(), "ACTIVITY_KIND_") + ":" + a.GetDetail()
	}
	return strings.Join(out, ", ")
}

func TestComments(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 3)
		owner, editor, viewer, outsider := h.Owner, h.Members[0], h.Members[1], h.Members[2]
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Discuss"})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), viewer, view)

		var added notesv1.AddCommentResponse
		raw := viewer.Call("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: "  looks good  \n"}, &added)
		Shape(t, raw, M{"comment": JComment(M{"noteId": note.GetId(), "authorUserId": viewer.ID, "body": "looks good"})})
		byViewer := added.GetComment()
		byEditor := addComment(t, editor, note.GetId(), "second")
		byOwner := addComment(t, owner, note.GetId(), "third")

		required := Want{Code: "invalid_argument", Reason: "comment_required", Message: "body is required"}
		Expect(t, viewer.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: " \t\n "}, &notesv1.AddCommentResponse{}), required)
		Expect(t, viewer.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId()}, &notesv1.AddCommentResponse{}), required)
		tooLong := Want{Code: "invalid_argument", Reason: "text_too_long", Params: map[string]string{"field": "body", "max": "100000"},
			Message: "a comment holds at most 100000 characters"}
		Expect(t, viewer.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: strings.Repeat("я", 100001)}, &notesv1.AddCommentResponse{}), tooLong)
		Expect(t, viewer.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: strings.Repeat("😀", 100001)}, &notesv1.AddCommentResponse{}), tooLong)
		longest := addComment(t, viewer, note.GetId(), "  "+strings.Repeat("😀", 100000)+"  ")
		if len([]rune(longest.GetBody())) != 100000 {
			t.Fatalf("a 100000 character comment came back with %d", len([]rune(longest.GetBody())))
		}
		Expect(t, outsider.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: "hi"}, &notesv1.AddCommentResponse{}), noteNotFound)
		Expect(t, outsider.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId()}, &notesv1.AddCommentResponse{}), noteNotFound)
		Expect(t, owner.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: "x", Body: "hi"}, &notesv1.AddCommentResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})

		var list notesv1.ListCommentsResponse
		raw = outsider.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"comments": L{}})
		raw = outsider.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: "999999999", IncludeResolved: true}, &list)
		Shape(t, raw, M{"comments": L{}})

		resolveNotFound := Want{Code: "not_found", Reason: "comment_not_found", Message: "comment not found"}
		Expect(t, editor.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)
		Expect(t, outsider.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)
		Expect(t, owner.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: "999999999", Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)
		Expect(t, owner.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: "c1"}, &notesv1.ResolveCommentResponse{}),
			Want{Code: "invalid_argument", Message: "comment_id is not a valid id"})
		stranger := NewHousehold(t, codec, 0).Owner
		Expect(t, stranger.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)

		var resolved notesv1.ResolveCommentResponse
		raw = viewer.Call("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: true}, &resolved)
		Shape(t, raw, M{"comment": JComment(M{"id": byViewer.GetId(), "noteId": note.GetId(), "authorUserId": viewer.ID, "body": "looks good", "resolved": true})})
		owner.Call("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byEditor.GetId(), Resolved: true}, &resolved)
		if !resolved.GetComment().GetResolved() {
			t.Fatalf("the note owner could not resolve another member's comment")
		}

		raw = editor.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: note.GetId()}, &list)
		Shape(t, raw, M{"comments": L{
			JComment(M{"id": byOwner.GetId(), "noteId": note.GetId(), "authorUserId": owner.ID, "body": "third"}),
			JComment(M{"id": longest.GetId(), "noteId": note.GetId(), "authorUserId": viewer.ID, "body": strings.Repeat("😀", 100000)}),
		}})
		raw = viewer.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: note.GetId(), IncludeResolved: true}, &list)
		Shape(t, raw, M{"comments": L{
			JComment(M{"id": byViewer.GetId(), "noteId": note.GetId(), "authorUserId": viewer.ID, "body": "looks good", "resolved": true}),
			JComment(M{"id": byEditor.GetId(), "noteId": note.GetId(), "authorUserId": editor.ID, "body": "second", "resolved": true}),
			JComment(M{"id": byOwner.GetId(), "noteId": note.GetId(), "authorUserId": owner.ID, "body": "third"}),
			JComment(M{"id": longest.GetId(), "noteId": note.GetId(), "authorUserId": viewer.ID, "body": strings.Repeat("😀", 100000)}),
		}})
		viewer.Call("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: false}, &resolved)
		if resolved.GetComment().GetResolved() {
			t.Fatalf("resolved=false did not reopen the comment")
		}

		Expect(t, owner.Refuse("ListComments", &notesv1.ListCommentsRequest{NoteId: "x"}, &notesv1.ListCommentsResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
		owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: getNote(t, owner, note.GetId()).GetShares()[1].GetId()}, &notesv1.UnshareResponse{})
		Expect(t, viewer.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byViewer.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)
		raw = viewer.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: note.GetId(), IncludeResolved: true}, &list)
		Shape(t, raw, M{"comments": L{}})

		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: note.GetId()}, &notesv1.DeleteNoteResponse{})
		Expect(t, owner.Refuse("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: byOwner.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{}), resolveNotFound)
		Expect(t, owner.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: "x"}, &notesv1.AddCommentResponse{}), noteNotFound)
		raw = owner.Call("ListComments", &notesv1.ListCommentsRequest{NoteId: note.GetId(), IncludeResolved: true}, &list)
		Shape(t, raw, M{"comments": L{}})
	})
}

func TestActivity(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 2)
		owner, editor, outsider := h.Owner, h.Members[0], h.Members[1]
		book := createNotebook(t, owner, "Book")
		note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Chores", NotebookId: book.GetId(), Blocks: []*notesv1.Block{
			todo("a", "  wash\nthe dishes  ", false), todo("b", "sweep", false),
		}})
		other := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Other", NotebookId: book.GetId()})
		trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Trashed", NotebookId: book.GetId()})
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: trashed.GetId()}, &notesv1.DeleteNoteResponse{})
		shareNote(t, owner, note.GetId(), editor, edit)
		shareNote(t, owner, note.GetId(), nil, view)

		update := func(u *User, blocks []*notesv1.Block, title string) {
			t.Helper()
			current := getNote(t, u, note.GetId())
			u.Call("UpdateNote", &notesv1.UpdateNoteRequest{NoteId: note.GetId(), Title: title, Blocks: blocks, ExpectedVersion: current.GetVersion()}, &notesv1.UpdateNoteResponse{})
		}
		update(editor, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), todo("b", "sweep", false)}, "")
		update(editor, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", false), todo("b", "sweep", false)}, "")
		update(owner, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), todo("b", "sweep", true)}, "")
		update(owner, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), todo("b", "sweep", true)}, "")
		update(owner, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), todo("b", "sweep", false)}, "Renamed")
		update(owner, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), paragraph("b", "sweep")}, "")
		update(owner, []*notesv1.Block{todo("a", "  wash\nthe dishes  ", true), {Id: "b", Type: notesv1.BlockType_BLOCK_TYPE_PARAGRAPH, Text: "sweep", Checked: true}}, "")
		addComment(t, editor, note.GetId(), strings.Repeat("ab ", 50)+"\nend")
		shareNotebook(t, owner, book.GetId(), editor, view)
		shareNotebook(t, owner, book.GetId(), nil, view)

		all, raw := listActivity(t, outsider, note.GetId(), 0)
		comment := strings.TrimSpace(strings.ReplaceAll(strings.Repeat("ab ", 50)+"\nend", "\n", " "))
		comment = comment[:119] + "…"
		want := "SHARED:, SHARED:" + editor.ID + ", COMMENTED:" + comment + ", EDITED:, EDITED:, EDITED:, EDITED:, EDITED:, TASK_UNCHECKED:wash the dishes, TASK_CHECKED:wash the dishes, SHARED:, SHARED:" + editor.ID + ", CREATED:"
		if got := kinds(all); got != want {
			t.Fatalf("activity =\n %s\nwant\n %s", got, want)
		}
		actors := []string{owner.ID, owner.ID, editor.ID, owner.ID, owner.ID, owner.ID, owner.ID, owner.ID, editor.ID, editor.ID, owner.ID, owner.ID, owner.ID}
		items := L{}
		for i, a := range all {
			items = append(items, JActivity(M{"id": a.GetId(), "noteId": note.GetId(), "actorUserId": actors[i], "kind": a.GetKind().String(), "detail": a.GetDetail()}))
		}
		Shape(t, raw, M{"activity": items})

		limited, _ := listActivity(t, owner, note.GetId(), 3)
		if len(limited) != 3 || limited[0].GetId() != all[0].GetId() {
			t.Fatalf("limit 3 gave %d entries", len(limited))
		}
		negative, _ := listActivity(t, owner, note.GetId(), -1)
		if len(negative) != len(all) {
			t.Fatalf("a negative limit gave %d entries", len(negative))
		}
		otherActivity, _ := listActivity(t, owner, other.GetId(), 500)
		if got := kinds(otherActivity); got != "SHARED:, SHARED:"+editor.ID+", CREATED:" {
			t.Fatalf("notebook shares recorded on the other note as %s", got)
		}
		trashedActivity, raw := listActivity(t, owner, trashed.GetId(), 0)
		if len(trashedActivity) != 0 {
			t.Fatalf("a trashed note answered activity %s", raw)
		}
		for i := 0; i < 55; i++ {
			addComment(t, owner, other.GetId(), "c")
		}
		many, _ := listActivity(t, owner, other.GetId(), 0)
		if len(many) != 50 {
			t.Fatalf("default limit gave %d entries, want 50", len(many))
		}
		for i := 0; i < 150; i++ {
			addComment(t, owner, other.GetId(), "c")
		}
		capped, _ := listActivity(t, owner, other.GetId(), 1000)
		if len(capped) != 200 {
			t.Fatalf("limit 1000 gave %d entries, want the 200 cap", len(capped))
		}

		stranger := NewHousehold(t, codec, 0).Owner
		hidden, raw := listActivity(t, stranger, note.GetId(), 0)
		if len(hidden) != 0 {
			t.Fatalf("another family sees activity: %s", raw)
		}
		Shape(t, raw, M{"activity": L{}})
		Expect(t, owner.Refuse("ListActivity", &notesv1.ListActivityRequest{NoteId: "1x"}, &notesv1.ListActivityResponse{}),
			Want{Code: "invalid_argument", Message: "note_id is not a valid id"})
	})
}
