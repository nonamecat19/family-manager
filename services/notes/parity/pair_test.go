//go:build parity

package parity

import (
	"fmt"
	"strings"
	"sync"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

type sent struct {
	resp *notesv1.ApplyNoteOpsResponse
	err  error
}

func applyAsync(u *User, noteID string, ops ...*notesv1.NoteOp) sent {
	var resp notesv1.ApplyNoteOpsResponse
	_, rerr, err := u.Notes().Invoke(NotesService, "ApplyNoteOps", &notesv1.ApplyNoteOpsRequest{NoteId: noteID, Ops: ops}, &resp)
	if err == nil && rerr != nil {
		err = rerr
	}
	return sent{resp: &resp, err: err}
}

func TestPairConcurrentEdits(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, partner := h.Owner, h.Members[0]

	items := make([]*notesv1.Block, 10)
	for i := range items {
		items[i] = todo(fmt.Sprintf("item%d", i), fmt.Sprintf("item %d", i), false)
	}
	list := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Shopping", Blocks: items})
	shareNote(t, owner, list.GetId(), partner, edit)

	var wg sync.WaitGroup
	start := make(chan struct{})
	results := make(chan sent, 40)
	for round := 0; round < 2; round++ {
		for i := range items {
			who := owner
			if i%2 == 1 {
				who = partner
			}
			wg.Add(1)
			go func(u *User, i, round int) {
				defer wg.Done()
				<-start
				results <- applyAsync(u, list.GetId(), opCheck(fmt.Sprintf("tick-%d-%d-%s", round, i, u.ID), fmt.Sprintf("item%d", i), true))
			}(who, i, round)
		}
		wg.Add(1)
		go func(round int) {
			defer wg.Done()
			<-start
			results <- applyAsync(partner, list.GetId(), opCheck(fmt.Sprintf("both-%d", round), "item0", true))
		}(round)
	}
	close(start)
	wg.Wait()
	close(results)
	for r := range results {
		if r.err != nil {
			t.Fatalf("a tick was refused: %v", r.err)
		}
		if len(r.resp.GetConflicts()) != 0 {
			t.Fatalf("ticking reported conflicts: %v", r.resp.GetConflicts())
		}
	}
	for _, u := range []*User{owner, partner} {
		got := getNote(t, u, list.GetId())
		if len(got.GetBlocks()) != len(items) || got.GetTaskDone() != int32(len(items)) || got.GetTaskTotal() != int32(len(items)) {
			t.Fatalf("after concurrent ticks %s sees %d/%d done in %s", u.Email, got.GetTaskDone(), got.GetTaskTotal(), blockTexts(got))
		}
		for _, b := range got.GetBlocks() {
			if !b.GetChecked() || b.GetConflictOfBlockId() != "" {
				t.Fatalf("block %s is checked=%v conflict=%q", b.GetId(), b.GetChecked(), b.GetConflictOfBlockId())
			}
		}
	}

	untick := applyAsync(owner, list.GetId(), opCheck("untick-0", "item0", false))
	if untick.err != nil {
		t.Fatalf("untick: %v", untick.err)
	}
	if seen := getNote(t, partner, list.GetId()); seen.GetBlocks()[0].GetChecked() || seen.GetTaskDone() != int32(len(items)-1) {
		t.Fatalf("the partner does not see the owner's untick: %s", blockTexts(seen))
	}

	draft := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Plan", Blocks: []*notesv1.Block{paragraph("p", "Saturday: market")}})
	shareNote(t, owner, draft.GetId(), partner, edit)
	base := getNote(t, owner, draft.GetId()).GetBlocks()[0].GetRevision()

	texts := map[*User]string{owner: "Saturday: market at nine", partner: "Saturday: market, then the park"}
	var pair sync.WaitGroup
	edits := make(chan sent, 2)
	for u, text := range texts {
		pair.Add(1)
		go func(u *User, text string) {
			defer pair.Done()
			edits <- applyAsync(u, draft.GetId(), opUpdate("same-"+u.ID, paragraph("p", text), base))
		}(u, text)
	}
	pair.Wait()
	close(edits)
	conflicts := 0
	for r := range edits {
		if r.err != nil {
			t.Fatalf("a same-block edit was refused: %v", r.err)
		}
		for _, c := range r.resp.GetConflicts() {
			if c.GetKind() != notesv1.NoteConflictKind_NOTE_CONFLICT_KIND_BLOCK_COPIED || c.GetBlockId() != "p" {
				t.Fatalf("unexpected conflict %v", c)
			}
			conflicts++
		}
	}
	if conflicts != 1 {
		t.Fatalf("two edits of one block reported %d conflicts, want 1", conflicts)
	}
	for _, u := range []*User{owner, partner} {
		got := getNote(t, u, draft.GetId())
		joined := blockTexts(got)
		for _, text := range texts {
			if !strings.Contains(joined, text) {
				t.Fatalf("%s lost %q: %s", u.Email, text, joined)
			}
		}
		if len(got.GetBlocks()) != 2 || got.GetBlocks()[0].GetId() != "p" || got.GetBlocks()[1].GetConflictOfBlockId() != "p" {
			t.Fatalf("%s does not see the conflict copy right after the block: %s", u.Email, joined)
		}
		author := got.GetBlocks()[1].GetConflictAuthorUserId()
		if author != owner.ID && author != partner.ID {
			t.Fatalf("the conflict copy names author %q", author)
		}
	}
}
