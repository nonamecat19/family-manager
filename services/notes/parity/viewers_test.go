//go:build parity

package parity

import (
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestViewerActivityHidesRemovedTasks(t *testing.T) {
	h := NewHousehold(t, JSON, 2)
	owner, editor, viewer := h.Owner, h.Members[0], h.Members[1]
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Errands", Blocks: []*notesv1.Block{
		todo("gone", "private errand", false), todo("kept", "bread", false),
	}})
	apply(t, owner, note.GetId(), opCheck("c1", "gone", true))
	apply(t, owner, note.GetId(), opCheck("c2", "kept", true))
	apply(t, owner, note.GetId(), opDelete("d1", "gone", 1))
	shareNote(t, owner, note.GetId(), editor, edit)
	shareNote(t, owner, note.GetId(), viewer, view)

	details := func(u *User) map[string]bool {
		t.Helper()
		all, _ := listActivity(t, u, note.GetId(), 0)
		seen := map[string]bool{}
		for _, a := range all {
			if a.GetKind() == notesv1.ActivityKind_ACTIVITY_KIND_TASK_CHECKED {
				seen[a.GetDetail()] = true
			}
		}
		return seen
	}
	if got := details(viewer); got["private errand"] || !got["bread"] || !got[""] {
		t.Fatalf("a viewer's activity shows %v; want the kept task named and the removed one unnamed", got)
	}
	for _, u := range []*User{owner, editor} {
		if got := details(u); !got["private errand"] || !got["bread"] {
			t.Fatalf("%s's activity shows %v; editors keep the full history", u.Email, got)
		}
	}
}
