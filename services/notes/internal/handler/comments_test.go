package handler

import (
	"strings"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

func h2Comment(t *testing.T, e h2Env, user string, noteID int64, body string) *notesv1.Comment {
	t.Helper()
	resp, err := e.h.AddComment(e.as(user), connect.NewRequest(&notesv1.AddCommentRequest{NoteId: h2ID(noteID), Body: body}))
	if err != nil {
		t.Fatal(err)
	}
	return resp.Msg.GetComment()
}

func TestCommentAddRecordsActivityAndEnqueuesTheEvent(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Alice, nil, false)
	if _, err := e.h.ShareNote(e.as(h2Alice), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Owner,
	})); err != nil {
		t.Fatal(err)
	}
	body := strings.Repeat("ab ", 50) + "\nend"
	comment := h2Comment(t, e, h2Owner, noteID, "  "+body+"\n")
	if comment.GetBody() != body || comment.GetAuthorUserId() != h2Owner || comment.GetResolved() || comment.GetCreatedAt() == nil {
		t.Fatalf("comment = %v", comment)
	}
	preview := strings.TrimSpace(strings.ReplaceAll(body, "\n", " "))[:119] + "…"
	got := e.activity(t, noteID)
	if got[len(got)-1] != "ACTIVITY_KIND_COMMENTED:"+preview+":"+h2Owner {
		t.Fatalf("activity = %v", got)
	}
	events := h2Events(t, e, "notes.comment.added")
	var event notesv1.CommentAddedEvent
	if len(events) != 1 || proto.Unmarshal(events[0], &event) != nil {
		t.Fatalf("%d comment events", len(events))
	}
	if event.GetFamilyId() != h2Family || event.GetNoteId() != h2ID(noteID) || event.GetCommentId() != comment.GetId() ||
		event.GetAuthorUserId() != h2Owner || event.GetNoteOwnerUserId() != h2Alice || event.GetOccurredAt() == nil {
		t.Fatalf("event = %v", &event)
	}
}

func TestCommentAddRefusals(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	_, err := e.h.AddComment(e.as(h2Owner), connect.NewRequest(&notesv1.AddCommentRequest{NoteId: h2ID(noteID), Body: " \t\n "}))
	h2Want(t, err, connect.CodeInvalidArgument, ReasonCommentRequired, "body is required")
	_, err = e.h.AddComment(e.as(h2Owner), connect.NewRequest(&notesv1.AddCommentRequest{NoteId: h2ID(noteID), Body: strings.Repeat("😀", 100001)}))
	h2Want(t, err, connect.CodeInvalidArgument, ReasonTextTooLong, "a comment holds at most 100000 characters")
	_, err = e.h.AddComment(e.as(h2Alice), connect.NewRequest(&notesv1.AddCommentRequest{NoteId: h2ID(noteID)}))
	h2Want(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	_, err = e.h.AddComment(e.as(h2Owner), connect.NewRequest(&notesv1.AddCommentRequest{NoteId: "x", Body: "hi"}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "note_id is not a valid id")
	longest := h2Comment(t, e, h2Owner, noteID, "  "+strings.Repeat("😀", 100000)+"  ")
	if len([]rune(longest.GetBody())) != 100000 {
		t.Fatalf("a 100000 character comment came back with %d", len([]rune(longest.GetBody())))
	}
	if n := e.count(t, `SELECT count(*) FROM note_event_outbox`); n != 1 {
		t.Fatalf("%d events, want only the accepted comment's", n)
	}
}

func TestCommentListAndResolve(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	for _, member := range []string{h2Alice, h2Bob} {
		if _, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
			NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: member,
		})); err != nil {
			t.Fatal(err)
		}
	}
	byAlice := h2Comment(t, e, h2Alice, noteID, "first")
	byBob := h2Comment(t, e, h2Bob, noteID, "second")
	notFound := func(err error) {
		t.Helper()
		h2Want(t, err, connect.CodeNotFound, ReasonCommentNotFound, "comment not found")
	}
	_, err := e.h.ResolveComment(e.as(h2Bob), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: byAlice.GetId(), Resolved: true}))
	notFound(err)
	_, err = e.h.ResolveComment(e.as(h2Owner), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: "999999999", Resolved: true}))
	notFound(err)
	_, err = e.h.ResolveComment(e.as(h2Owner), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: "c1"}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "comment_id is not a valid id")
	resolved, err := e.h.ResolveComment(e.as(h2Alice), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: byAlice.GetId(), Resolved: true}))
	if err != nil || !resolved.Msg.GetComment().GetResolved() {
		t.Fatalf("author resolve = %v, %v", resolved, err)
	}
	if _, err := e.h.ResolveComment(e.as(h2Owner), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: byBob.GetId(), Resolved: true})); err != nil {
		t.Fatalf("the note owner could not resolve: %v", err)
	}
	open, err := e.h.ListComments(e.as(h2Alice), connect.NewRequest(&notesv1.ListCommentsRequest{NoteId: h2ID(noteID)}))
	if err != nil || len(open.Msg.GetComments()) != 0 {
		t.Fatalf("open comments = %v, %v", open, err)
	}
	all, err := e.h.ListComments(e.as(h2Alice), connect.NewRequest(&notesv1.ListCommentsRequest{NoteId: h2ID(noteID), IncludeResolved: true}))
	if err != nil || len(all.Msg.GetComments()) != 2 || all.Msg.GetComments()[0].GetId() != byAlice.GetId() {
		t.Fatalf("all comments = %v, %v", all, err)
	}
	stranger := "77777777-7777-7777-7777-777777777777"
	hidden, err := e.h.ListComments(e.as(stranger), connect.NewRequest(&notesv1.ListCommentsRequest{NoteId: h2ID(noteID), IncludeResolved: true}))
	if err != nil || len(hidden.Msg.GetComments()) != 0 {
		t.Fatalf("a member who cannot see the note listed %v, %v", hidden, err)
	}
	_, err = e.h.ResolveComment(e.as(stranger), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: byAlice.GetId()}))
	notFound(err)
	if _, err := e.pool.Exec(e.ctx, `UPDATE notes SET deleted_at = now() WHERE id = $1`, noteID); err != nil {
		t.Fatal(err)
	}
	_, err = e.h.ResolveComment(e.as(h2Owner), connect.NewRequest(&notesv1.ResolveCommentRequest{CommentId: byAlice.GetId()}))
	notFound(err)
	trashed, err := e.h.ListComments(e.as(h2Owner), connect.NewRequest(&notesv1.ListCommentsRequest{NoteId: h2ID(noteID), IncludeResolved: true}))
	if err != nil || len(trashed.Msg.GetComments()) != 0 {
		t.Fatalf("a trashed note listed %v, %v", trashed, err)
	}
}

func TestActivityLimitsAndVisibility(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	for range 205 {
		h2Comment(t, e, h2Owner, noteID, "c")
	}
	for limit, want := range map[int32]int{0: 50, -1: 50, 3: 3, 1000: 200} {
		resp, err := e.h.ListActivity(e.as(h2Owner), connect.NewRequest(&notesv1.ListActivityRequest{NoteId: h2ID(noteID), Limit: limit}))
		if err != nil || len(resp.Msg.GetActivity()) != want {
			t.Fatalf("limit %d gave %d entries (%v), want %d", limit, len(resp.Msg.GetActivity()), err, want)
		}
	}
	latest, err := e.h.ListActivity(e.as(h2Owner), connect.NewRequest(&notesv1.ListActivityRequest{NoteId: h2ID(noteID), Limit: 1}))
	if err != nil {
		t.Fatal(err)
	}
	if entry := latest.Msg.GetActivity()[0]; entry.GetKind() != notesv1.ActivityKind_ACTIVITY_KIND_COMMENTED || entry.GetDetail() != "c" {
		t.Fatalf("latest entry = %v", entry)
	}
	hidden, err := e.h.ListActivity(e.as(h2Alice), connect.NewRequest(&notesv1.ListActivityRequest{NoteId: h2ID(noteID)}))
	if err != nil || len(hidden.Msg.GetActivity()) != 0 {
		t.Fatalf("activity for a note the caller cannot see: %v, %v", hidden, err)
	}
	_, err = e.h.ListActivity(e.as(h2Owner), connect.NewRequest(&notesv1.ListActivityRequest{NoteId: "1x"}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "note_id is not a valid id")
}
