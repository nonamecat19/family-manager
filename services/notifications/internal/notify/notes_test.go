package notify

import (
	"maps"
	"slices"
	"testing"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/nnc/family-manager/libs/go/events"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func notesFixture() *fixture {
	f := newFixture()
	f.member(alice, family, "notes", "finance")
	f.member(bob, family, "notes")
	f.member(carol, other, "notes")
	return f
}

func sharedWith(subject notesv1.ShareSubject, member string) *notesv1.NoteSharedEvent {
	return &notesv1.NoteSharedEvent{
		FamilyId: family, NoteId: "7", ShareId: "1", Subject: subject, MemberUserId: member,
		SharedByUserId: bob, OccurredAt: timestamppb.New(time.Unix(1_800_000_000, 0)),
	}
}

func sentTo(f *fixture) []string {
	return slices.Sorted(maps.Keys(recipients(f.sender.sent())))
}

func TestAMemberShareReachesOnlyThatMembersNotesApp(t *testing.T) {
	f := notesFixture()

	if err := f.handle(t, events.SubjectNotesNoteShared,
		sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, alice)); err != nil {
		t.Fatalf("Handle: %v", err)
	}

	if got, want := sentTo(f), []string{token(alice, "notes", "phone")}; !slices.Equal(got, want) {
		t.Fatalf("sent to %v, want %v", got, want)
	}
	msg := f.sender.sent()[0]
	if msg.Title != "Спільна нотатка" || msg.Body != "З вами поділилися нотаткою." {
		t.Errorf("message = %q / %q", msg.Title, msg.Body)
	}
	want := map[string]string{"topic": "notes.note.shared", "family_id": family, "note_id": "7"}
	if !maps.Equal(msg.Data, want) {
		t.Errorf("data = %v, want %v", msg.Data, want)
	}
}

func TestAFamilyShareSkipsTheSharerAndOtherFamilies(t *testing.T) {
	f := notesFixture()

	if err := f.handle(t, events.SubjectNotesNoteShared,
		sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_FAMILY, "")); err != nil {
		t.Fatalf("Handle: %v", err)
	}

	if got, want := sentTo(f), []string{token(alice, "notes", "phone")}; !slices.Equal(got, want) {
		t.Fatalf("sent to %v, want %v", got, want)
	}
}

func TestANotebookShareLeadsToTheNotebook(t *testing.T) {
	f := notesFixture()
	ev := sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, alice)
	ev.NoteId, ev.NotebookId = "", "3"

	if err := f.handle(t, events.SubjectNotesNoteShared, ev); err != nil {
		t.Fatalf("Handle: %v", err)
	}

	msg := f.sender.sent()[0]
	if msg.Body != "З вами поділилися блокнотом." || msg.Data["notebook_id"] != "3" {
		t.Errorf("body = %q, data = %v", msg.Body, msg.Data)
	}
	if _, ok := msg.Data["note_id"]; ok {
		t.Errorf("an empty note_id was sent: %v", msg.Data)
	}
}

func TestAMalformedShareReachesNobody(t *testing.T) {
	for name, change := range map[string]func(*notesv1.NoteSharedEvent){
		"member share without a member": func(e *notesv1.NoteSharedEvent) { e.MemberUserId = "" },
		"no subject":                    func(e *notesv1.NoteSharedEvent) { e.Subject = 0 },
		"no target":                     func(e *notesv1.NoteSharedEvent) { e.NoteId = "" },
		"no sharer":                     func(e *notesv1.NoteSharedEvent) { e.SharedByUserId = "" },
		"shared with oneself":           func(e *notesv1.NoteSharedEvent) { e.MemberUserId = bob },
		"member of another family":      func(e *notesv1.NoteSharedEvent) { e.MemberUserId = carol },
	} {
		t.Run(name, func(t *testing.T) {
			f := notesFixture()
			ev := sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, alice)
			change(ev)

			if err := f.handle(t, events.SubjectNotesNoteShared, ev); err != nil {
				t.Fatalf("Handle: %v", err)
			}
			if got := f.sender.sent(); len(got) != 0 {
				t.Fatalf("sent %v", got)
			}
		})
	}
}

func TestAMutedNotesTopicIsNotSent(t *testing.T) {
	f := notesFixture()
	f.mute(alice, "notes.note.shared")

	if err := f.handle(t, events.SubjectNotesNoteShared,
		sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, alice)); err != nil {
		t.Fatalf("Handle: %v", err)
	}
	if got := f.sender.sent(); len(got) != 0 {
		t.Fatalf("sent %v", got)
	}
}

func TestSharingSeveralNotesInARowSendsOnePush(t *testing.T) {
	f := notesFixture()
	for _, noteID := range []string{"7", "8", "9"} {
		ev := sharedWith(notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, alice)
		ev.NoteId = noteID
		if err := f.handle(t, events.SubjectNotesNoteShared, ev); err != nil {
			t.Fatalf("Handle: %v", err)
		}
	}
	if got := len(f.sender.sent()); got != 1 {
		t.Fatalf("%d pushes, want 1", got)
	}
}

func commented(author, owner, commentID string) *notesv1.CommentAddedEvent {
	return &notesv1.CommentAddedEvent{
		FamilyId: family, NoteId: "7", CommentId: commentID, AuthorUserId: author, NoteOwnerUserId: owner,
		OccurredAt: timestamppb.New(time.Unix(1_800_000_000, 0)),
	}
}

func TestACommentReachesTheNoteOwnerOnceAndCarriesNoText(t *testing.T) {
	f := notesFixture()
	for _, commentID := range []string{"1", "2"} {
		if err := f.handle(t, events.SubjectNotesCommentAdded, commented(bob, alice, commentID)); err != nil {
			t.Fatalf("Handle: %v", err)
		}
	}

	if got, want := sentTo(f), []string{token(alice, "notes", "phone")}; !slices.Equal(got, want) {
		t.Fatalf("sent to %v, want %v", got, want)
	}
	if got := len(f.sender.sent()); got != 1 {
		t.Fatalf("%d pushes for one burst", got)
	}
	msg := f.sender.sent()[0]
	if msg.Title != "Новий коментар" || msg.Body != "До вашої нотатки додано коментар." {
		t.Errorf("message = %q / %q", msg.Title, msg.Body)
	}
	if msg.Data["note_id"] != "7" || msg.Data["comment_id"] != "1" {
		t.Errorf("data = %v", msg.Data)
	}
}

func TestACommentNeverNotifiesItsAuthorOrAnOwnerOutsideTheFamily(t *testing.T) {
	for name, ev := range map[string]*notesv1.CommentAddedEvent{
		"own note":                commented(alice, alice, "1"),
		"no owner":                commented(bob, "", "1"),
		"no author":               commented("", alice, "1"),
		"owner in another family": commented(bob, carol, "1"),
		"owner id is not a uuid":  commented(bob, "nobody", "1"),
		"author id is not a uuid": commented("nobody", alice, "1"),
	} {
		t.Run(name, func(t *testing.T) {
			f := notesFixture()
			if err := f.handle(t, events.SubjectNotesCommentAdded, ev); err != nil {
				t.Fatalf("Handle: %v", err)
			}
			if got := f.sender.sent(); len(got) != 0 {
				t.Fatalf("sent %v", got)
			}
		})
	}
}
