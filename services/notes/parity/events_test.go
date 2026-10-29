//go:build parity

package parity

import (
	"bytes"
	"context"
	"regexp"
	"sync"
	"testing"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"google.golang.org/protobuf/proto"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

type event struct {
	Subject string
	ID      string
	Data    []byte
	At      time.Time
}

type tap struct {
	mu     sync.Mutex
	events []event
}

func listen(t *testing.T) (*tap, *nats.Conn) {
	t.Helper()
	nc, err := nats.Connect(Environment(t).NATSURL, nats.Name("notes-parity"))
	if err != nil {
		t.Fatalf("NATS at %s: %v (set NOTES_PARITY_NATS_URL)", Environment(t).NATSURL, err)
	}
	t.Cleanup(nc.Close)
	tp := &tap{}
	sub, err := nc.Subscribe("notes.>", func(m *nats.Msg) {
		tp.mu.Lock()
		defer tp.mu.Unlock()
		tp.events = append(tp.events, event{Subject: m.Subject, ID: m.Header.Get("Nats-Msg-Id"), Data: append([]byte(nil), m.Data...), At: time.Now()})
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sub.Unsubscribe() })
	if err := nc.Flush(); err != nil {
		t.Fatal(err)
	}
	return tp, nc
}

func (tp *tap) of(t *testing.T, familyID string) []event {
	t.Helper()
	tp.mu.Lock()
	defer tp.mu.Unlock()
	var out []event
	for _, e := range tp.events {
		var family string
		switch e.Subject {
		case "notes.note.shared":
			var m notesv1.NoteSharedEvent
			if proto.Unmarshal(e.Data, &m) == nil {
				family = m.GetFamilyId()
			}
		case "notes.comment.added":
			var m notesv1.CommentAddedEvent
			if proto.Unmarshal(e.Data, &m) == nil {
				family = m.GetFamilyId()
			}
		default:
			t.Fatalf("unexpected subject %q", e.Subject)
		}
		if family == familyID {
			out = append(out, e)
		}
	}
	return out
}

func (tp *tap) wait(t *testing.T, familyID string, n int) []event {
	t.Helper()
	var got []event
	Eventually(t, 15*time.Second, "notes events", func() bool {
		got = tp.of(t, familyID)
		return len(got) >= n
	})
	time.Sleep(2500 * time.Millisecond)
	got = tp.of(t, familyID)
	if len(got) != n {
		t.Fatalf("%d events for the family, want %d: %v", len(got), n, got)
	}
	return got
}

var msgID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func decodeEvent(t *testing.T, e event, into proto.Message, start time.Time) {
	t.Helper()
	if !msgID.MatchString(e.ID) {
		t.Fatalf("%s Nats-Msg-Id = %q, want a UUID", e.Subject, e.ID)
	}
	if err := proto.Unmarshal(e.Data, into); err != nil {
		t.Fatalf("%s payload: %v", e.Subject, err)
	}
	if len(into.ProtoReflect().GetUnknown()) != 0 {
		t.Fatalf("%s payload carries unknown fields", e.Subject)
	}
	canonical, err := proto.MarshalOptions{Deterministic: true}.Marshal(into)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(canonical, e.Data) {
		t.Fatalf("%s payload bytes are not the canonical encoding:\n got %x\nwant %x", e.Subject, e.Data, canonical)
	}
}

func occurred(t *testing.T, subject string, at time.Time, start time.Time) {
	t.Helper()
	if at.Before(start.Add(-5*time.Second)) || at.After(time.Now().Add(5*time.Second)) {
		t.Fatalf("%s occurred_at %v is not between %v and now", subject, at, start)
	}
}

func TestEventsNotesStream(t *testing.T) {
	_, nc := listen(t)
	h := NewHousehold(t, JSON, 1)
	note := createNote(t, h.Owner, &notesv1.CreateNoteRequest{Title: "stream"})
	shareNote(t, h.Owner, note.GetId(), h.Members[0], view)
	js, err := jetstream.New(nc)
	if err != nil {
		t.Fatal(err)
	}
	var info *jetstream.StreamInfo
	Eventually(t, 15*time.Second, "the NOTES stream", func() bool {
		stream, err := js.Stream(context.Background(), "NOTES")
		if err != nil {
			return false
		}
		info, err = stream.Info(context.Background())
		return err == nil
	})
	cfg := info.Config
	if len(cfg.Subjects) != 1 || cfg.Subjects[0] != "notes.>" || cfg.Retention != jetstream.LimitsPolicy ||
		cfg.MaxAge != 30*24*time.Hour || cfg.Storage != jetstream.FileStorage || cfg.Duplicates != 2*time.Hour {
		t.Fatalf("NOTES stream config = subjects %v retention %v max age %v storage %v duplicates %v",
			cfg.Subjects, cfg.Retention, cfg.MaxAge, cfg.Storage, cfg.Duplicates)
	}
}

func TestEventsShared(t *testing.T) {
	tp, _ := listen(t)
	start := time.Now()
	h := NewHousehold(t, JSON, 2)
	owner, alice, bob := h.Owner, h.Members[0], h.Members[1]
	home(t, owner)
	home(t, alice)
	note := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Event note"})
	toAlice := shareNote(t, owner, note.GetId(), alice, view)
	shareNote(t, owner, note.GetId(), alice, edit)
	toFamily := shareNote(t, owner, note.GetId(), nil, view)
	shareNote(t, owner, note.GetId(), nil, edit)
	book := createNotebook(t, alice, "Alice's book")
	toBob := shareNotebook(t, alice, book.GetId(), bob, edit)
	bookFamily := shareNotebook(t, alice, book.GetId(), nil, view)
	updateNote(t, owner, note.GetId(), "Edited")
	owner.Call("Unshare", &notesv1.UnshareRequest{NoteId: note.GetId(), ShareId: toAlice.GetId()}, &notesv1.UnshareResponse{})
	again := shareNote(t, owner, note.GetId(), alice, view)

	events := tp.wait(t, h.ID, 5)
	want := []*notesv1.NoteSharedEvent{
		{FamilyId: h.ID, NoteId: note.GetId(), ShareId: toAlice.GetId(), Subject: member, MemberUserId: alice.ID, SharedByUserId: owner.ID},
		{FamilyId: h.ID, NoteId: note.GetId(), ShareId: toFamily.GetId(), Subject: family, SharedByUserId: owner.ID},
		{FamilyId: h.ID, NotebookId: book.GetId(), ShareId: toBob.GetId(), Subject: member, MemberUserId: bob.ID, SharedByUserId: alice.ID},
		{FamilyId: h.ID, NotebookId: book.GetId(), ShareId: bookFamily.GetId(), Subject: family, SharedByUserId: alice.ID},
		{FamilyId: h.ID, NoteId: note.GetId(), ShareId: again.GetId(), Subject: member, MemberUserId: alice.ID, SharedByUserId: owner.ID},
	}
	ids := map[string]bool{}
	for i, e := range events {
		if e.Subject != "notes.note.shared" {
			t.Fatalf("event %d subject %q", i, e.Subject)
		}
		var got notesv1.NoteSharedEvent
		decodeEvent(t, e, &got, start)
		if got.GetOccurredAt() == nil {
			t.Fatalf("event %d has no occurred_at", i)
		}
		occurred(t, e.Subject, got.GetOccurredAt().AsTime(), start)
		got.OccurredAt = nil
		if !proto.Equal(&got, want[i]) {
			t.Fatalf("event %d = %v, want %v", i, &got, want[i])
		}
		if ids[e.ID] {
			t.Fatalf("Nats-Msg-Id %s repeats", e.ID)
		}
		ids[e.ID] = true
	}
	if again.GetId() == toAlice.GetId() {
		t.Fatalf("a share after unshare reused the old id")
	}
}

func TestEventsCommentAdded(t *testing.T) {
	tp, _ := listen(t)
	start := time.Now()
	h := NewHousehold(t, JSON, 1)
	owner, alice := h.Owner, h.Members[0]
	homeBook := home(t, owner)
	note := createNote(t, alice, &notesv1.CreateNoteRequest{Title: "Comment me", NotebookId: homeBook.GetId()})
	first := addComment(t, owner, note.GetId(), "first")
	second := addComment(t, alice, note.GetId(), "second")
	alice.Refuse("AddComment", &notesv1.AddCommentRequest{NoteId: note.GetId(), Body: " "}, &notesv1.AddCommentResponse{})
	owner.Call("ResolveComment", &notesv1.ResolveCommentRequest{CommentId: first.GetId(), Resolved: true}, &notesv1.ResolveCommentResponse{})

	events := tp.wait(t, h.ID, 2)
	want := []*notesv1.CommentAddedEvent{
		{FamilyId: h.ID, NoteId: note.GetId(), CommentId: first.GetId(), AuthorUserId: owner.ID, NoteOwnerUserId: alice.ID},
		{FamilyId: h.ID, NoteId: note.GetId(), CommentId: second.GetId(), AuthorUserId: alice.ID, NoteOwnerUserId: alice.ID},
	}
	seen := map[string]bool{}
	for i, e := range events {
		if seen[e.ID] {
			t.Fatalf("Nats-Msg-Id %s repeats", e.ID)
		}
		seen[e.ID] = true
		if e.Subject != "notes.comment.added" {
			t.Fatalf("event %d subject %q", i, e.Subject)
		}
		var got notesv1.CommentAddedEvent
		decodeEvent(t, e, &got, start)
		if got.GetOccurredAt() == nil {
			t.Fatalf("event %d has no occurred_at", i)
		}
		occurred(t, e.Subject, got.GetOccurredAt().AsTime(), start)
		got.OccurredAt = nil
		if !proto.Equal(&got, want[i]) {
			t.Fatalf("event %d = %v, want %v", i, &got, want[i])
		}
	}
}

func TestEventsMemberRevocation(t *testing.T) {
	tp, _ := listen(t)
	h := NewHousehold(t, JSON, 1)
	owner, bob := h.Owner, h.Members[0]
	homeBook := home(t, owner)
	inHome := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Family note", NotebookId: homeBook.GetId()})
	private := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Just for Bob"})
	shareNote(t, owner, private.GetId(), bob, edit)
	book := createNotebook(t, owner, "Bob's book")
	shareNotebook(t, owner, book.GetId(), bob, view)
	familyNote := createNote(t, owner, &notesv1.CreateNoteRequest{Title: "Family shared"})
	familyShare := shareNote(t, owner, familyNote.GetId(), nil, view)
	getNote(t, bob, private.GetId())
	getNote(t, bob, inHome.GetId())
	tp.wait(t, h.ID, 3)

	h.Remove(bob)
	stale := Want{Code: "failed_precondition", Reason: "membership_stale", Message: "This family membership has ended; sign in again."}
	Eventually(t, 20*time.Second, "the removal to reach notes", func() bool {
		_, rerr := bob.Do("GetNote", &notesv1.GetNoteRequest{NoteId: inHome.GetId()}, &notesv1.GetNoteResponse{})
		return rerr != nil && rerr.Reason == "membership_stale"
	})
	for _, p := range procedures(t) {
		if p.Name == "UploadNoteImage" {
			continue
		}
		_, rerr := bob.Do(p.Name, p.In(), p.Out())
		Expect(t, rerr, stale)
	}
	Expect(t, bob.Refuse("UploadNoteImage", &notesv1.UploadNoteImageRequest{NoteId: inHome.GetId(), Image: pngBytes, ContentType: "image/png"}, &notesv1.UploadNoteImageResponse{}), stale)

	var shares notesv1.ListSharesResponse
	owner.Call("ListShares", &notesv1.ListSharesRequest{NoteId: private.GetId()}, &shares)
	if len(shares.GetShares()) != 0 {
		t.Fatalf("a removed member keeps note shares: %v", shares.GetShares())
	}
	owner.Call("ListShares", &notesv1.ListSharesRequest{NotebookId: book.GetId()}, &shares)
	if len(shares.GetShares()) != 0 {
		t.Fatalf("a removed member keeps notebook shares: %v", shares.GetShares())
	}
	owner.Call("ListShares", &notesv1.ListSharesRequest{NoteId: familyNote.GetId()}, &shares)
	if len(shares.GetShares()) != 1 || shares.GetShares()[0].GetId() != familyShare.GetId() {
		t.Fatalf("a member removal touched the family share: %v", shares.GetShares())
	}
	notInFamily := Want{Code: "failed_precondition", Reason: "member_not_in_family", Message: "this person is not in your family"}
	Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: private.GetId(), Subject: member, MemberUserId: bob.ID, Permission: view}, &notesv1.ShareNoteResponse{}), notInFamily)
	Expect(t, owner.Refuse("ShareNotebook", &notesv1.ShareNotebookRequest{NotebookId: book.GetId(), Subject: member, MemberUserId: bob.ID}, &notesv1.ShareNotebookResponse{}), notInFamily)
	Expect(t, owner.Refuse("ShareNote", &notesv1.ShareNoteRequest{NoteId: "999999999", Subject: member, MemberUserId: bob.ID}, &notesv1.ShareNoteResponse{}), noteNotFound)

	bob.Refresh()
	if _, ok := bob.Claims()["family_id"]; ok {
		t.Fatalf("a removed member's refreshed token still names the family")
	}
	Expect(t, bob.Refuse("ListNotebooks", &notesv1.ListNotebooksRequest{}, &notesv1.ListNotebooksResponse{}),
		Want{Code: "failed_precondition", Reason: "no_family", Message: "The caller belongs to no family yet."})

	h.Join(bob)
	Eventually(t, 20*time.Second, "the rejoin to reach notes", func() bool {
		_, rerr := bob.Do("GetNote", &notesv1.GetNoteRequest{NoteId: inHome.GetId()}, &notesv1.GetNoteResponse{})
		return rerr == nil
	})
	books, _ := listNotebooks(t, bob, "")
	if len(books) != 1 || books[0].GetId() != homeBook.GetId() {
		t.Fatalf("after rejoining Bob sees %v, want only the home notebook", books)
	}
	Expect(t, bob.Refuse("GetNote", &notesv1.GetNoteRequest{NoteId: private.GetId()}, &notesv1.GetNoteResponse{}), noteNotFound)
	Eventually(t, 20*time.Second, "the joined event to reach notes", func() bool {
		_, rerr := owner.Do("ShareNote", &notesv1.ShareNoteRequest{NoteId: private.GetId(), Subject: member, MemberUserId: bob.ID, Permission: view}, &notesv1.ShareNoteResponse{})
		if rerr != nil && rerr.Reason != "member_not_in_family" {
			t.Fatalf("share after rejoin: %v", rerr)
		}
		return rerr == nil
	})
	if got := getNote(t, bob, private.GetId()); got.GetCanEdit() {
		t.Fatalf("a fresh view share after rejoining allows edits")
	}
	if !getNote(t, bob, inHome.GetId()).GetCanEdit() {
		t.Fatalf("after rejoining the home notebook is not editable for Bob")
	}
}
