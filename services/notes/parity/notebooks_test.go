//go:build parity

package parity

import (
	"sort"
	"strings"
	"sync"
	"testing"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func listNotebooks(t *testing.T, u *User, locale string) ([]*notesv1.Notebook, []byte) {
	t.Helper()
	var resp notesv1.ListNotebooksResponse
	raw := u.Call("ListNotebooks", &notesv1.ListNotebooksRequest{Locale: locale}, &resp)
	return resp.GetNotebooks(), raw
}

func createNotebook(t *testing.T, u *User, name string) *notesv1.Notebook {
	t.Helper()
	var resp notesv1.CreateNotebookResponse
	u.Call("CreateNotebook", &notesv1.CreateNotebookRequest{Name: name}, &resp)
	return resp.GetNotebook()
}

func home(t *testing.T, u *User) *notesv1.Notebook {
	t.Helper()
	books, _ := listNotebooks(t, u, "")
	for _, book := range books {
		if book.GetName() == "Дім" || book.GetName() == "Home" {
			return book
		}
	}
	t.Fatalf("no home notebook among %v", books)
	return nil
}

func byID[T interface{ GetId() string }](items []T) map[string]T {
	out := make(map[string]T, len(items))
	for _, item := range items {
		out[item.GetId()] = item
	}
	return out
}

func sortedRaw(t *testing.T, raw []byte, key string) []any {
	t.Helper()
	object, ok := Decode(t, raw).(map[string]any)
	if !ok {
		t.Fatalf("not an object: %s", raw)
	}
	items, _ := object[key].([]any)
	sort.Slice(items, func(i, j int) bool {
		a := items[i].(map[string]any)["id"].(string)
		b := items[j].(map[string]any)["id"].(string)
		if len(a) != len(b) {
			return len(a) < len(b)
		}
		return a < b
	})
	return items
}

func TestNotebooksHomeFirstOpen(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 3)
		var wg sync.WaitGroup
		results := make([][]*notesv1.Notebook, len(h.Everyone()))
		for i, u := range h.Everyone() {
			wg.Add(1)
			go func(i int, u *User) {
				defer wg.Done()
				var resp notesv1.ListNotebooksResponse
				raw, rerr, err := u.Notes().Invoke(NotesService, "ListNotebooks", &notesv1.ListNotebooksRequest{}, &resp)
				if err != nil || rerr != nil {
					t.Errorf("concurrent ListNotebooks: %v %v %s", err, rerr, raw)
					return
				}
				results[i] = resp.GetNotebooks()
			}(i, u)
		}
		wg.Wait()
		if t.Failed() {
			return
		}
		var homeID string
		for i, books := range results {
			if len(books) != 1 || books[0].GetName() != "Дім" {
				t.Fatalf("user %d sees %v, want exactly one Дім notebook", i, books)
			}
			if homeID == "" {
				homeID = books[0].GetId()
			}
			if books[0].GetId() != homeID {
				t.Fatalf("users see different home notebooks %s and %s", homeID, books[0].GetId())
			}
		}
		owner := results[0][0].GetOwnerUserId()
		found := false
		for _, u := range h.Everyone() {
			if u.ID == owner {
				found = true
			}
		}
		if !found {
			t.Fatalf("home owner %s is not a family member", owner)
		}
		for _, u := range h.Everyone() {
			_, raw := listNotebooks(t, u, "en")
			Shape(t, raw, M{"notebooks": L{JNotebook(M{"id": homeID, "familyId": h.ID, "ownerUserId": owner, "name": "Дім"})}})
		}
		var shares notesv1.ListSharesResponse
		raw := h.Members[1].Call("ListShares", &notesv1.ListSharesRequest{NotebookId: homeID}, &shares)
		Shape(t, raw, M{"shares": L{JShare(M{"subject": "SHARE_SUBJECT_FAMILY", "permission": "SHARE_PERMISSION_EDIT", "grantedByUserId": owner})}})
	})
}

func TestNotebooksHomeLocale(t *testing.T) {
	cases := []struct {
		name, claim, requested, want string
	}{
		{"default claim", "", "", "Дім"},
		{"request en", "", "en", "Home"},
		{"request en-GB", "", "en-GB", "Home"},
		{"request EN_us", "", "EN_us", "Home"},
		{"request unknown keeps the claim", "", "de", "Дім"},
		{"claim en", "en", "", "Home"},
		{"request beats claim", "en", "uk", "Дім"},
		{"unknown request falls back to claim en", "en", "fr-FR", "Home"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			h := NewHousehold(t, JSON, 0)
			if c.claim != "" {
				h.Owner.SetLocale(c.claim)
			}
			books, _ := listNotebooks(t, h.Owner, c.requested)
			if len(books) != 1 || books[0].GetName() != c.want {
				t.Fatalf("home notebook = %v, want %q", books, c.want)
			}
		})
	}
	t.Run("change feed names it too", func(t *testing.T) {
		h := NewHousehold(t, JSON, 0)
		var resp notesv1.ListNoteChangesResponse
		h.Owner.Call("ListNoteChanges", &notesv1.ListNoteChangesRequest{Locale: "en"}, &resp)
		if len(resp.GetNotebooks()) != 1 || resp.GetNotebooks()[0].GetName() != "Home" {
			t.Fatalf("change feed notebooks = %v, want Home", resp.GetNotebooks())
		}
		books, _ := listNotebooks(t, h.Owner, "uk")
		if len(books) != 1 || books[0].GetName() != "Home" {
			t.Fatalf("a later locale renamed the home notebook: %v", books)
		}
	})
}

func TestNotebooksCRUD(t *testing.T) {
	EachCodec(t, func(t *testing.T, codec Codec) {
		h := NewHousehold(t, codec, 1)
		owner, member := h.Owner, h.Members[0]
		homeBook := home(t, owner)

		var created notesv1.CreateNotebookResponse
		raw := owner.Call("CreateNotebook", &notesv1.CreateNotebookRequest{Name: "  Recipes  ", ParentId: homeBook.GetId()}, &created)
		book := created.GetNotebook()
		Shape(t, raw, M{"notebook": JNotebook(M{"familyId": h.ID, "ownerUserId": owner.ID, "name": "Recipes"})})

		for _, name := range []string{"", "   ", "\t\n"} {
			Expect(t, owner.Refuse("CreateNotebook", &notesv1.CreateNotebookRequest{Name: name}, &notesv1.CreateNotebookResponse{}),
				Want{Code: "invalid_argument", Reason: "name_required", Message: "name is required"})
		}
		Expect(t, owner.Refuse("CreateNotebook", &notesv1.CreateNotebookRequest{Name: strings.Repeat("я", 256)}, &notesv1.CreateNotebookResponse{}),
			Want{Code: "internal"})
		longest := createNotebook(t, owner, strings.Repeat("я", 255))
		if len([]rune(longest.GetName())) != 255 {
			t.Fatalf("255 character name came back as %d characters", len([]rune(longest.GetName())))
		}

		createNote(t, owner, &notesv1.CreateNoteRequest{Title: "in recipes", NotebookId: book.GetId()})
		createNote(t, owner, &notesv1.CreateNoteRequest{Title: "also in recipes", NotebookId: book.GetId()})
		var updated notesv1.UpdateNotebookResponse
		raw = owner.Call("UpdateNotebook", &notesv1.UpdateNotebookRequest{
			NotebookId: book.GetId(), Name: " Cooking ", ParentId: homeBook.GetId(), Archived: true,
		}, &updated)
		Shape(t, raw, M{"notebook": JNotebook(M{"id": book.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "Cooking", "noteCount": 2})})
		Expect(t, owner.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: " "}, &notesv1.UpdateNotebookResponse{}),
			Want{Code: "invalid_argument", Reason: "name_required", Message: "name is required"})

		books, raw := listNotebooks(t, owner, "")
		if len(books) != 3 {
			t.Fatalf("owner sees %d notebooks, want home, Cooking and the long one", len(books))
		}
		items := sortedRaw(t, raw, "notebooks")
		want := L{
			JNotebook(M{"id": homeBook.GetId(), "familyId": h.ID, "ownerUserId": homeBook.GetOwnerUserId(), "name": "Дім"}),
			JNotebook(M{"id": book.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": "Cooking", "noteCount": 2}),
			JNotebook(M{"id": longest.GetId(), "familyId": h.ID, "ownerUserId": owner.ID, "name": strings.Repeat("я", 255)}),
		}
		sort.SliceStable(want, func(i, j int) bool {
			a, b := want[i].(M)["id"].(string), want[j].(M)["id"].(string)
			if len(a) != len(b) {
				return len(a) < len(b)
			}
			return a < b
		})
		if err := match("$.notebooks", want, items); err != nil {
			t.Fatal(err)
		}
		var archived notesv1.ListNotebooksResponse
		owner.Call("ListNotebooks", &notesv1.ListNotebooksRequest{IncludeArchived: true}, &archived)
		if len(archived.GetNotebooks()) != 3 {
			t.Fatalf("include_archived changed the list: %v", archived.GetNotebooks())
		}

		memberBooks, _ := listNotebooks(t, member, "")
		if len(memberBooks) != 1 || memberBooks[0].GetId() != homeBook.GetId() {
			t.Fatalf("member sees %v, want only the home notebook", memberBooks)
		}

		notFound := Want{Code: "not_found", Reason: "notebook_not_found", Message: "that notebook does not exist"}
		ownerOnly := Want{Code: "permission_denied", Reason: "owner_required", Message: "only the notebook's owner can do that"}
		Expect(t, member.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: "x"}, &notesv1.UpdateNotebookResponse{}), notFound)
		Expect(t, member.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{}), notFound)
		Expect(t, owner.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: "999999999", Name: "x"}, &notesv1.UpdateNotebookResponse{}), notFound)
		Expect(t, owner.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: " 999999999 "}, &notesv1.DeleteNotebookResponse{}), notFound)
		Expect(t, owner.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: "abc", Name: "x"}, &notesv1.UpdateNotebookResponse{}),
			Want{Code: "invalid_argument", Message: "notebook_id is not a valid id"})

		homeOwner, other := owner, member
		if homeBook.GetOwnerUserId() == member.ID {
			homeOwner, other = member, owner
		}
		Expect(t, other.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: homeBook.GetId(), Name: "Mine"}, &notesv1.UpdateNotebookResponse{}), ownerOnly)
		Expect(t, other.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: homeBook.GetId()}, &notesv1.DeleteNotebookResponse{}), ownerOnly)
		var renamedHome notesv1.UpdateNotebookResponse
		homeOwner.Call("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: homeBook.GetId(), Name: "Our home"}, &renamedHome)
		if renamedHome.GetNotebook().GetName() != "Our home" {
			t.Fatalf("home rename = %v", renamedHome.GetNotebook())
		}

		shareNotebook(t, owner, book.GetId(), member, notesv1.SharePermission_SHARE_PERMISSION_VIEW)
		Expect(t, member.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: "x"}, &notesv1.UpdateNotebookResponse{}), ownerOnly)
		Expect(t, member.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{}), ownerOnly)
		shareNotebook(t, owner, book.GetId(), member, notesv1.SharePermission_SHARE_PERMISSION_EDIT)
		Expect(t, member.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: "x"}, &notesv1.UpdateNotebookResponse{}), ownerOnly)

		other2 := NewHousehold(t, codec, 0)
		Expect(t, other2.Owner.Refuse("UpdateNotebook", &notesv1.UpdateNotebookRequest{NotebookId: book.GetId(), Name: "x"}, &notesv1.UpdateNotebookResponse{}), notFound)
		Expect(t, other2.Owner.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{}), notFound)

		var notesIn notesv1.ListNotesResponse
		owner.Call("ListNotes", &notesv1.ListNotesRequest{NotebookId: book.GetId()}, &notesIn)
		raw = owner.Call("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{})
		Shape(t, raw, M{})
		for _, note := range notesIn.GetNotes() {
			got := getNote(t, owner, note.GetId())
			if got.GetNotebookId() != "" {
				t.Fatalf("note %s still names the deleted notebook %s", note.GetId(), got.GetNotebookId())
			}
			if got.GetVersion() != note.GetVersion() {
				t.Fatalf("deleting the notebook changed the note version %d -> %d", note.GetVersion(), got.GetVersion())
			}
		}
		Expect(t, owner.Refuse("DeleteNotebook", &notesv1.DeleteNotebookRequest{NotebookId: book.GetId()}, &notesv1.DeleteNotebookResponse{}), notFound)
		var inbox notesv1.ListNotesResponse
		owner.Call("ListNotes", &notesv1.ListNotesRequest{InboxOnly: true}, &inbox)
		if len(inbox.GetNotes()) != 2 {
			t.Fatalf("inbox holds %d notes after the notebook delete, want 2", len(inbox.GetNotes()))
		}
	})
}

func TestNotebooksNoteCount(t *testing.T) {
	h := NewHousehold(t, JSON, 1)
	owner, member := h.Owner, h.Members[0]
	book := createNotebook(t, owner, "Counted")
	visible := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "one", NotebookId: book.GetId()})
	createNote(t, owner, &notesv1.CreateNoteRequest{Title: "two", NotebookId: book.GetId()})
	archived := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "three", NotebookId: book.GetId()})
	owner.Call("ArchiveNote", &notesv1.ArchiveNoteRequest{NoteId: archived.GetId(), Archived: true}, &notesv1.ArchiveNoteResponse{})
	trashed := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "four", NotebookId: book.GetId()})
	owner.Call("DeleteNote", &notesv1.DeleteNoteRequest{NoteId: trashed.GetId()}, &notesv1.DeleteNoteResponse{})

	count := func(u *User) int32 {
		books, _ := listNotebooks(t, u, "")
		for _, b := range books {
			if b.GetId() == book.GetId() {
				return b.GetNoteCount()
			}
		}
		return -1
	}
	if got := count(owner); got != 3 {
		t.Fatalf("owner note_count = %d, want 3 (archived counted, trashed not)", got)
	}
	if got := count(member); got != -1 {
		t.Fatalf("member sees the unshared notebook (count %d)", got)
	}
	shareNote(t, owner, visible.GetId(), member, notesv1.SharePermission_SHARE_PERMISSION_VIEW)
	if got := count(member); got != -1 {
		t.Fatalf("a note share made the notebook visible (count %d)", got)
	}
	shareNotebook(t, owner, book.GetId(), member, notesv1.SharePermission_SHARE_PERMISSION_VIEW)
	if got := count(member); got != 3 {
		t.Fatalf("member note_count = %d, want 3", got)
	}
}
