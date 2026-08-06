package handler

import (
	"fmt"
	"slices"
	"testing"

	"connectrpc.com/connect"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func TestSearchAgainstPostgres(t *testing.T) {
	ctx, pool := h3Database(t)
	family := h3NewFamily(t)
	owner, other := h3NewPerson(t, family), h3NewPerson(t, family)
	h := New(Options{Pool: pool})

	var book int64
	if err := pool.QueryRow(ctx, `INSERT INTO groups (title, color, version, created_at, updated_at, family_id, owner_user_id)
		VALUES ('Kitchen', 'DEFAULT', 0, now(), now(), $1, $2) RETURNING id`, owner.family, owner.user).Scan(&book); err != nil {
		t.Fatal(err)
	}
	list := h3InsertNote(ctx, t, pool, owner, "Grocery list", `[{"id":"a","type":"BLOCK_TYPE_TODO","text":"milk"},{"id":"b","text":"eggs"}]`, "milk\neggs")
	plans := h3InsertNote(ctx, t, pool, owner, "Weekend plans", "", "visit the grocery store")
	receipts := h3InsertNote(ctx, t, pool, owner, "Old grocery receipts", "", "")
	archived := h3InsertNote(ctx, t, pool, owner, "Grocery archive", "", "")
	trashed := h3InsertNote(ctx, t, pool, owner, "Grocery trash", "", "")
	for i, id := range []int64{list, plans, receipts} {
		if _, err := pool.Exec(ctx, "UPDATE notes SET updated_at = now() + make_interval(secs => $2) WHERE id = $1", id, i); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, "UPDATE notes SET group_id = $2 WHERE id = $1", list, book); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE notes SET archived = true WHERE id = $1", archived); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE notes SET deleted_at = now() WHERE id = $1", trashed); err != nil {
		t.Fatal(err)
	}

	search := func(p h3Person, req *notesv1.SearchRequest) *notesv1.SearchResponse {
		t.Helper()
		resp, err := h.Search(p.ctx(ctx), connect.NewRequest(req))
		if err != nil {
			t.Fatal(err)
		}
		return resp.Msg
	}
	ids := func(resp *notesv1.SearchResponse) []string {
		out := []string{}
		for _, hit := range resp.GetHits() {
			out = append(out, hit.GetNoteId())
		}
		return out
	}
	want := func(ids ...int64) []string {
		out := []string{}
		for _, id := range ids {
			out = append(out, fmt.Sprint(id))
		}
		return out
	}

	all := search(owner, &notesv1.SearchRequest{Query: "  GROCERY  "})
	if got := ids(all); !slices.Equal(got, want(receipts, list, plans)) || all.GetSearchedNotes() != 3 {
		t.Fatalf("grocery = %v, want title matches by updated_at then the rest", got)
	}
	hit := all.GetHits()[1]
	if hit.GetKind() != notesv1.SearchFacet_SEARCH_FACET_NOTES || hit.GetNotebookId() != fmt.Sprint(book) ||
		hit.GetContext() != "Kitchen" || hit.GetSnippet() != "milk eggs" || hit.GetUpdatedAt() == nil {
		t.Fatalf("hit = %v", hit)
	}
	for _, facet := range []notesv1.SearchFacet{notesv1.SearchFacet_SEARCH_FACET_ALL, notesv1.SearchFacet_SEARCH_FACET_TASKS, notesv1.SearchFacet_SEARCH_FACET_NOTEBOOKS} {
		resp := search(owner, &notesv1.SearchRequest{Query: "receipts", Facet: facet})
		if len(resp.GetHits()) != 1 || resp.GetHits()[0].GetKind() != facet {
			t.Fatalf("facet %v was not echoed: %v", facet, resp)
		}
	}
	if got := ids(search(owner, &notesv1.SearchRequest{Query: "grocery", Limit: 2})); !slices.Equal(got, want(receipts, list)) {
		t.Fatalf("limit 2 = %v", got)
	}
	if got := search(owner, &notesv1.SearchRequest{Query: "' ’ ` ´"}); len(got.GetHits()) != 0 || got.GetHits() == nil {
		t.Fatalf("apostrophes only = %v", got)
	}
	_, err := h.Search(owner.ctx(ctx), connect.NewRequest(&notesv1.SearchRequest{Query: " \t\n"}))
	h3Expect(t, err, h3Want{connect.CodeInvalidArgument, ReasonQueryRequired, "query is required"})

	if got := search(other, &notesv1.SearchRequest{Query: "grocery"}); len(got.GetHits()) != 0 {
		t.Fatalf("another member found private notes: %v", ids(got))
	}
	h3ShareNote(ctx, t, pool, owner, list, other, 1)
	shared := search(other, &notesv1.SearchRequest{Query: "grocery"})
	if got := ids(shared); !slices.Equal(got, want(list)) || shared.GetHits()[0].GetContext() != "" || shared.GetHits()[0].GetNotebookId() != fmt.Sprint(book) {
		t.Fatalf("shared note hit = %v", shared)
	}
}
