//go:build parity

package parity

import (
	"fmt"
	"strings"
	"testing"
	"time"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func search(t *testing.T, u *User, req *notesv1.SearchRequest) (*notesv1.SearchResponse, []byte) {
	t.Helper()
	var resp notesv1.SearchResponse
	raw := u.Call("Search", req, &resp)
	return &resp, raw
}

func hitIDs(resp *notesv1.SearchResponse) []string {
	out := make([]string, len(resp.GetHits()))
	for i, h := range resp.GetHits() {
		out[i] = h.GetNoteId()
	}
	return out
}

func pause() {
	time.Sleep(15 * time.Millisecond)
}

func TestSearch(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, other := h.Owner, h.Members[0]
		book := createNotebook(t, owner, "Kitchen")
		list := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Grocery list", NotebookId: book.GetId(), Blocks: []*notesv1.Block{todo("a", "milk", false), paragraph("b", "eggs")}})
		pause()
		plans := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Weekend plans", Blocks: []*notesv1.Block{paragraph("a", "visit the grocery store on Saturday")}})
		pause()
		second := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Old grocery receipts"})
		pause()
		archived := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Grocery archive"})
		owner.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: archived.GetId(), Archived: true}, &notesv1.ArchiveNoteResponse{})
		trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Grocery trash"})
		owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: trashed.GetId()}, &notesv1.DeleteNoteResponse{})
		unrelated := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Taxes"})
		_ = unrelated

		resp, raw := search(t, owner, &notesv1.SearchRequest{Query: "  GROCERY  "})
		sameIDs(t, "grocery", hitIDs(resp), second.GetId(), list.GetId(), plans.GetId())
		Shape(t, raw, M{
			"hits": L{
				JHit(M{"noteId": second.GetId(), "title": "Old grocery receipts"}),
				JHit(M{"noteId": list.GetId(), "notebookId": book.GetId(), "title": "Grocery list", "context": "Kitchen", "snippet": "milk eggs"}),
				JHit(M{"noteId": plans.GetId(), "title": "Weekend plans", "snippet": "visit the grocery store on Saturday"}),
			},
			"elapsedMs": "<num>", "searchedNotes": 3,
		})
		for i, hit := range resp.GetHits() {
			want := getNote(t, owner, hit.GetNoteId()).GetUpdatedAt().AsTime()
			if !hit.GetUpdatedAt().AsTime().Equal(want) {
				t.Fatalf("hit %d updated_at %v, want the note's %v", i, hit.GetUpdatedAt().AsTime(), want)
			}
		}

		for facet, kind := range map[notesv1.SearchFacet]string{
			notesv1.SearchFacet_SEARCH_FACET_ALL:       "SEARCH_FACET_ALL",
			notesv1.SearchFacet_SEARCH_FACET_NOTES:     "SEARCH_FACET_NOTES",
			notesv1.SearchFacet_SEARCH_FACET_TASKS:     "SEARCH_FACET_TASKS",
			notesv1.SearchFacet_SEARCH_FACET_NOTEBOOKS: "SEARCH_FACET_NOTEBOOKS",
		} {
			_, raw := search(t, owner, &notesv1.SearchRequest{Query: "receipts", Facet: facet})
			Shape(t, raw, M{"hits": L{JHit(M{"kind": kind, "noteId": second.GetId(), "title": "Old grocery receipts"})}, "elapsedMs": "<num>", "searchedNotes": 1})
		}

		limited, raw := search(t, owner, &notesv1.SearchRequest{Query: "grocery", Limit: 2})
		sameIDs(t, "limit 2", hitIDs(limited), second.GetId(), list.GetId())
		Shape(t, raw, M{"hits": "<any>", "elapsedMs": "<num>", "searchedNotes": 2})
		limited, _ = search(t, owner, &notesv1.SearchRequest{Query: "grocery", Limit: 1})
		sameIDs(t, "limit 1", hitIDs(limited), second.GetId())

		nothing, raw := search(t, owner, &notesv1.SearchRequest{Query: "zzqxv"})
		Shape(t, raw, M{"hits": L{}, "elapsedMs": "<num>", "searchedNotes": 0})
		_ = nothing
		quotes, raw := search(t, owner, &notesv1.SearchRequest{Query: "' ’ ` ´"})
		Shape(t, raw, M{"hits": L{}, "elapsedMs": "<num>", "searchedNotes": 0})
		_ = quotes
		required := Want{Code: "invalid_argument", Reason: "query_required", Message: "query is required"}
		Expect(t, owner.Refuse("Search", &notesv1.SearchRequest{Query: " \t\n"}, &notesv1.SearchResponse{}), required)

		hidden, _ := search(t, other, &notesv1.SearchRequest{Query: "grocery"})
		if len(hidden.GetHits()) != 0 {
			t.Fatalf("another member found private notes: %v", hitIDs(hidden))
		}
		shareNote(t, owner, list.GetId(), other, view)
		seen, raw := search(t, other, &notesv1.SearchRequest{Query: "grocery"})
		Shape(t, raw, M{"hits": L{JHit(M{"noteId": list.GetId(), "notebookId": book.GetId(), "title": "Grocery list", "snippet": "milk eggs"})},
			"elapsedMs": "<num>", "searchedNotes": 1})
		_ = seen
		shareNotebook(t, owner, book.GetId(), other, view)
		_, raw = search(t, other, &notesv1.SearchRequest{Query: "grocery"})
		Shape(t, raw, M{"hits": L{JHit(M{"noteId": list.GetId(), "notebookId": book.GetId(), "title": "Grocery list", "context": "Kitchen", "snippet": "milk eggs"})},
			"elapsedMs": "<num>", "searchedNotes": 1})
		stranger := NewHousehold(t, codec, 0).Owner
		none, _ := search(t, stranger, &notesv1.SearchRequest{Query: "grocery"})
		if len(none.GetHits()) != 0 {
			t.Fatalf("another family found notes")
		}

		updateNote(t, owner, plans.GetId(), "", paragraph("a", "visit the grocery store on Saturday"), paragraph("b", "and more"))
		reordered, _ := search(t, owner, &notesv1.SearchRequest{Query: "grocery"})
		sameIDs(t, "after an edit", hitIDs(reordered), second.GetId(), list.GetId(), plans.GetId())
		updateNote(t, owner, list.GetId(), "", todo("a", "milk", true), paragraph("b", "eggs"))
		reordered, _ = search(t, owner, &notesv1.SearchRequest{Query: "grocery"})
		sameIDs(t, "title matches by updated_at", hitIDs(reordered), list.GetId(), second.GetId(), plans.GetId())
	})
}

func TestSearchText(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	owner := h.Owner
	food := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Їжа на тиждень", Blocks: []*notesv1.Block{paragraph("a", "Ґречка, борщ і вареники")}})
	memory := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Пам'ять про бабусю"})
	english := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Don't forget", Blocks: []*notesv1.Block{paragraph("a", "the dentist appointment")}})
	commented := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Plain"})
	addComment(t, owner, commented.GetId(), "remember the umbrella")
	filed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Scans"})
	upload, _ := createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: filed.GetId(), FileName: "passport-scan.pdf", ContentType: "text/plain", SizeBytes: 3})
	put(t, upload.GetUploadUrl(), []byte("abc"), 3)
	pending, _ := createUpload(t, owner, &notesv1.CreateAttachmentUploadRequest{NoteId: commented.GetId(), FileName: "unconfirmed-zebra.txt", ContentType: "text/plain", SizeBytes: 3})
	_ = pending
	owner.Call("ConfirmAttachmentUpload", &notesv1.ConfirmAttachmentUploadRequest{AttachmentId: upload.GetAttachment().GetId()}, &notesv1.ConfirmAttachmentUploadResponse{})

	cases := []struct {
		query string
		want  []string
	}{
		{"їжа", []string{food.GetId()}},
		{"ІЖА", []string{food.GetId()}},
		{"гречка", []string{food.GetId()}},
		{"борщ вареники", []string{food.GetId()}},
		{"борщ піца", nil},
		{"памʼять", []string{memory.GetId()}},
		{"пам’ять бабусю", []string{memory.GetId()}},
		{"память", []string{memory.GetId()}},
		{"dont", []string{english.GetId()}},
		{"dentist", []string{english.GetId()}},
		{"dentits", []string{english.GetId()}},
		{"umbrella", []string{commented.GetId()}},
		{"passport", []string{filed.GetId()}},
		{"zebra", nil},
		{"100%", nil},
		{"a_b", nil},
	}
	for _, c := range cases {
		resp, _ := search(t, owner, &notesv1.SearchRequest{Query: c.query})
		sameIDs(t, fmt.Sprintf("search %q", c.query), hitIDs(resp), c.want...)
	}
	many := strings.Repeat("dentist ", 8) + "zzzz"
	resp, _ := search(t, owner, &notesv1.SearchRequest{Query: many})
	sameIDs(t, "only the first eight terms count", hitIDs(resp), english.GetId())
	resp, _ = search(t, owner, &notesv1.SearchRequest{Query: "dentist" + strings.Repeat("x", 200)})
	sameIDs(t, "a long term is cut to 100 characters and still matches by similarity", hitIDs(resp), english.GetId())
}

func TestSearchLimits(t *testing.T) {
	h := NewHousehold(t, JSON, 0)
	owner := h.Owner
	for i := 0; i < 205; i++ {
		createNote(t, owner, &notesv1.CreateNoteRequest{Title: fmt.Sprintf("bulk item %d", i)})
	}
	resp, _ := search(t, owner, &notesv1.SearchRequest{Query: "bulk"})
	if len(resp.GetHits()) != 20 || resp.GetSearchedNotes() != 20 {
		t.Fatalf("default limit gave %d hits", len(resp.GetHits()))
	}
	resp, _ = search(t, owner, &notesv1.SearchRequest{Query: "bulk", Limit: -4})
	if len(resp.GetHits()) != 20 {
		t.Fatalf("a negative limit gave %d hits", len(resp.GetHits()))
	}
	resp, _ = search(t, owner, &notesv1.SearchRequest{Query: "bulk", Limit: 1000})
	if len(resp.GetHits()) != 200 || resp.GetSearchedNotes() != 200 {
		t.Fatalf("limit 1000 gave %d hits, want the 200 cap", len(resp.GetHits()))
	}
}
