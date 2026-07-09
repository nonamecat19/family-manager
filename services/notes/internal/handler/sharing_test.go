package handler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"strconv"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	fmauth "github.com/nnc/family-manager/libs/go/auth"
	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/rpc"
	notesv1 "github.com/nnc/family-manager/sdk/go/notes/v1"
)

const (
	h2Family = "22222222-2222-2222-2222-222222222222"
	h2Owner  = "11111111-1111-1111-1111-111111111111"
	h2Alice  = "33333333-3333-3333-3333-333333333333"
	h2Bob    = "44444444-4444-4444-4444-444444444444"
)

type h2Env struct {
	ctx  context.Context
	pool *pgxpool.Pool
	h    *Handler
}

func h2Setup(t *testing.T) h2Env {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		t.Skip("NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	conn, err := pgx.Connect(ctx, admin)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.WithoutCancel(ctx)) })
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_handler_" + hex.EncodeToString(suffix[:])
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create scratch database: %v", err)
	}
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		drop, stop := context.WithTimeout(context.Background(), 30*time.Second)
		defer stop()
		_, _ = conn.Exec(drop, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	schema, err := os.ReadFile("../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	return h2Env{ctx: ctx, pool: pool, h: New(Options{Pool: pool})}
}

func (e h2Env) as(user string) context.Context {
	return fmauth.WithClaims(e.ctx, &fmauth.Claims{UserID: user, FamilyID: h2Family})
}

func (e h2Env) notebook(t *testing.T, owner string, home bool) int64 {
	t.Helper()
	var id int64
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO groups (title, color, version, created_at, updated_at, family_id,
		owner_user_id, home) VALUES ('book', 'BLUE', 0, now(), now(), $1, $2, $3) RETURNING id`,
		pgconv.MustUUID(h2Family), pgconv.MustUUID(owner), home).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func (e h2Env) note(t *testing.T, owner string, book *int64, trashed bool) int64 {
	t.Helper()
	var id int64
	if err := e.pool.QueryRow(e.ctx, `INSERT INTO notes (title, status, priority, version, created_at, updated_at,
		family_id, owner_user_id, group_id, deleted_at, last_edited_by_user_id)
		VALUES ('n', 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2, $3, CASE WHEN $4::bool THEN now() END, $2)
		RETURNING id`, pgconv.MustUUID(h2Family), pgconv.MustUUID(owner), book, trashed).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func (e h2Env) count(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	if err := e.pool.QueryRow(e.ctx, query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func (e h2Env) activity(t *testing.T, noteID int64) []string {
	t.Helper()
	rows, err := e.pool.Query(e.ctx, `SELECT kind, detail, actor_user_id FROM note_activity WHERE note_id = $1 ORDER BY id`, noteID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var kind int16
		var detail string
		var actor pgtype.UUID
		if err := rows.Scan(&kind, &detail, &actor); err != nil {
			t.Fatal(err)
		}
		out = append(out, notesv1.ActivityKind(kind).String()+":"+detail+":"+pgconv.UUIDString(actor))
	}
	return out
}

func h2Events(t *testing.T, e h2Env, subject string) [][]byte {
	t.Helper()
	rows, err := e.pool.Query(e.ctx, `SELECT payload FROM note_event_outbox WHERE subject = $1 ORDER BY created_at, id`, subject)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out [][]byte
	for rows.Next() {
		var payload []byte
		if err := rows.Scan(&payload); err != nil {
			t.Fatal(err)
		}
		out = append(out, payload)
	}
	return out
}

func h2Want(t *testing.T, err error, code connect.Code, reason, message string) {
	t.Helper()
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("error %v, want %s %q", err, code, message)
	}
	if cerr.Code() != code || cerr.Message() != message {
		t.Fatalf("error %s %q, want %s %q", cerr.Code(), cerr.Message(), code, message)
	}
	got, _, _ := rpc.ReasonOf(cerr)
	if got != reason {
		t.Fatalf("reason %q, want %q", got, reason)
	}
}

func h2ID(id int64) string {
	return strconv.FormatInt(id, 10)
}

func TestShareNoteUpsertsRecordsAndAnnouncesOnce(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	first, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: " " + h2ID(noteID) + " ", Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: " " + h2Alice + "\t",
	}))
	if err != nil {
		t.Fatal(err)
	}
	share := first.Msg.GetShare()
	if share.GetMemberUserId() != h2Alice || share.GetPermission() != notesv1.SharePermission_SHARE_PERMISSION_VIEW ||
		share.GetGrantedByUserId() != h2Owner || share.GetSubject() != notesv1.ShareSubject_SHARE_SUBJECT_MEMBER {
		t.Fatalf("share = %v", share)
	}
	again, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Alice,
		Permission: notesv1.SharePermission_SHARE_PERMISSION_EDIT,
	}))
	if err != nil {
		t.Fatal(err)
	}
	if again.Msg.GetShare().GetId() != share.GetId() || again.Msg.GetShare().GetPermission() != notesv1.SharePermission_SHARE_PERMISSION_EDIT {
		t.Fatalf("re-share = %v, want %s upgraded", again.Msg.GetShare(), share.GetId())
	}
	if _, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY,
	})); err != nil {
		t.Fatal(err)
	}
	got := e.activity(t, noteID)
	want := []string{"ACTIVITY_KIND_SHARED:" + h2Alice + ":" + h2Owner, "ACTIVITY_KIND_SHARED:" + h2Alice + ":" + h2Owner,
		"ACTIVITY_KIND_SHARED::" + h2Owner}
	if len(got) != len(want) {
		t.Fatalf("activity = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("activity = %v, want %v", got, want)
		}
	}
	events := h2Events(t, e, "notes.note.shared")
	if len(events) != 2 {
		t.Fatalf("%d shared events, want 2 (a re-share is not announced)", len(events))
	}
	var event notesv1.NoteSharedEvent
	if err := proto.Unmarshal(events[0], &event); err != nil {
		t.Fatal(err)
	}
	if event.GetFamilyId() != h2Family || event.GetNoteId() != h2ID(noteID) || event.GetShareId() != share.GetId() ||
		event.GetMemberUserId() != h2Alice || event.GetSharedByUserId() != h2Owner || event.GetOccurredAt() == nil {
		t.Fatalf("event = %v", &event)
	}
}

func TestShareNoteRefusesAMemberRecordedRemoved(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	if _, err := e.pool.Exec(e.ctx, `INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
		VALUES ($1, $2, 5, true)`, pgconv.MustUUID(h2Family), pgconv.MustUUID(h2Bob)); err != nil {
		t.Fatal(err)
	}
	_, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Bob,
	}))
	h2Want(t, err, connect.CodeFailedPrecondition, ReasonMemberNotInFamily, "this person is not in your family")
	book := e.notebook(t, h2Owner, false)
	_, err = e.h.ShareNotebook(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNotebookRequest{
		NotebookId: h2ID(book), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Bob,
	}))
	h2Want(t, err, connect.CodeFailedPrecondition, ReasonMemberNotInFamily, "this person is not in your family")
	if n := e.count(t, `SELECT count(*) FROM shares`); n != 0 {
		t.Fatalf("%d shares after a refused share", n)
	}
	if n := e.count(t, `SELECT count(*) FROM note_activity`) + e.count(t, `SELECT count(*) FROM note_event_outbox`); n != 0 {
		t.Fatalf("a refused share left %d activity or event rows", n)
	}
	if _, err := e.pool.Exec(e.ctx, `UPDATE notes_member_revisions SET removed = false, revision = 6`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Bob,
	})); err != nil {
		t.Fatalf("share after the join was projected: %v", err)
	}
	outsider := "123e4567-e89b-12d3-a456-426614174000"
	if _, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: outsider,
	})); err != nil {
		t.Fatalf("sharing with an id that is not a known member: %v", err)
	}
}

func TestShareNotebookRecordsSharedOnTheOwnersLiveNotes(t *testing.T) {
	e := h2Setup(t)
	book := e.notebook(t, h2Owner, false)
	live := e.note(t, h2Owner, &book, false)
	trashed := e.note(t, h2Owner, &book, true)
	foreign := e.note(t, h2Alice, &book, false)
	elsewhere := e.note(t, h2Owner, nil, false)
	resp, err := e.h.ShareNotebook(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNotebookRequest{
		NotebookId: h2ID(book), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Bob,
		Permission: notesv1.SharePermission_SHARE_PERMISSION_EDIT,
	}))
	if err != nil {
		t.Fatal(err)
	}
	if resp.Msg.GetShare().GetPermission() != notesv1.SharePermission_SHARE_PERMISSION_EDIT {
		t.Fatalf("share = %v", resp.Msg.GetShare())
	}
	if got := e.activity(t, live); len(got) != 1 || got[0] != "ACTIVITY_KIND_SHARED:"+h2Bob+":"+h2Owner {
		t.Fatalf("live note activity = %v", got)
	}
	for _, id := range []int64{trashed, foreign, elsewhere} {
		if got := e.activity(t, id); len(got) != 0 {
			t.Fatalf("note %d activity = %v, want none", id, got)
		}
	}
	events := h2Events(t, e, "notes.note.shared")
	var event notesv1.NoteSharedEvent
	if len(events) != 1 || proto.Unmarshal(events[0], &event) != nil || event.GetNotebookId() != h2ID(book) || event.GetNoteId() != "" {
		t.Fatalf("notebook share events = %d %v", len(events), &event)
	}
	_, err = e.h.ShareNotebook(e.as(h2Alice), connect.NewRequest(&notesv1.ShareNotebookRequest{
		NotebookId: h2ID(book), Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY,
	}))
	h2Want(t, err, connect.CodeNotFound, ReasonNotebookNotFound, "that notebook does not exist")
	_, err = e.h.ShareNotebook(e.as(h2Bob), connect.NewRequest(&notesv1.ShareNotebookRequest{
		NotebookId: h2ID(book), Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY,
	}))
	h2Want(t, err, connect.CodePermissionDenied, ReasonOwnerRequired, "only the notebook's owner can share it")
}

func TestShareValidationOrder(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	member := notesv1.ShareSubject_SHARE_SUBJECT_MEMBER
	family := notesv1.ShareSubject_SHARE_SUBJECT_FAMILY
	cases := []struct {
		req     *notesv1.ShareNoteRequest
		code    connect.Code
		reason  string
		message string
	}{
		{&notesv1.ShareNoteRequest{NoteId: "999999999", Subject: notesv1.ShareSubject(7)}, connect.CodeInvalidArgument, "", "subject must be MEMBER or FAMILY"},
		{&notesv1.ShareNoteRequest{NoteId: h2ID(noteID), Subject: member, MemberUserId: "alice"}, connect.CodeInvalidArgument, "", "member_user_id is required when subject is MEMBER"},
		{&notesv1.ShareNoteRequest{NoteId: "999999999", Subject: member, MemberUserId: h2Owner}, connect.CodeInvalidArgument, ReasonAlreadyOwner, "you already own this"},
		{&notesv1.ShareNoteRequest{NoteId: h2ID(noteID), Subject: family, MemberUserId: h2Alice}, connect.CodeInvalidArgument, "", "member_user_id must be empty when subject is FAMILY"},
		{&notesv1.ShareNoteRequest{NoteId: "999999999", Subject: family, MemberUserId: "  "}, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist"},
		{&notesv1.ShareNoteRequest{NoteId: "nope", Subject: family}, connect.CodeInvalidArgument, "", "note_id is not a valid id"},
	}
	for _, c := range cases {
		_, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(c.req))
		h2Want(t, err, c.code, c.reason, c.message)
	}
	_, err := e.h.ShareNote(e.as(h2Alice), connect.NewRequest(&notesv1.ShareNoteRequest{NoteId: h2ID(noteID), Subject: family}))
	h2Want(t, err, connect.CodeNotFound, ReasonNoteNotFound, "that note does not exist")
	_, err = e.h.ShareNote(e.as("not-a-uuid"), connect.NewRequest(&notesv1.ShareNoteRequest{NoteId: h2ID(noteID), Subject: notesv1.ShareSubject(7)}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "the caller's subject is not a user id")
}

func TestShareUnshareAndListShares(t *testing.T) {
	e := h2Setup(t)
	noteID := e.note(t, h2Owner, nil, false)
	other := e.note(t, h2Owner, nil, false)
	shared, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(noteID), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Alice,
	}))
	if err != nil {
		t.Fatal(err)
	}
	shareID := shared.Msg.GetShare().GetId()
	list, err := e.h.ListShares(e.as(h2Alice), connect.NewRequest(&notesv1.ListSharesRequest{NoteId: h2ID(noteID)}))
	if err != nil || len(list.Msg.GetShares()) != 1 || list.Msg.GetShares()[0].GetId() != shareID {
		t.Fatalf("ListShares = %v, %v", list, err)
	}
	_, err = e.h.ListShares(e.as(h2Owner), connect.NewRequest(&notesv1.ListSharesRequest{NoteId: h2ID(noteID), NotebookId: "1"}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "exactly one of note_id and notebook_id is required")
	notFound := func(err error) {
		t.Helper()
		h2Want(t, err, connect.CodeNotFound, ReasonShareNotFound, "share not found")
	}
	_, err = e.h.Unshare(e.as(h2Owner), connect.NewRequest(&notesv1.UnshareRequest{NoteId: h2ID(other), ShareId: shareID}))
	notFound(err)
	_, err = e.h.Unshare(e.as(h2Alice), connect.NewRequest(&notesv1.UnshareRequest{NoteId: h2ID(noteID), ShareId: shareID}))
	notFound(err)
	_, err = e.h.Unshare(e.as(h2Owner), connect.NewRequest(&notesv1.UnshareRequest{NoteId: h2ID(noteID), NotebookId: "1", ShareId: "x"}))
	h2Want(t, err, connect.CodeInvalidArgument, "", "share_id is not a valid id")
	if _, err := e.pool.Exec(e.ctx, `UPDATE notes SET deleted_at = now() WHERE id = $1`, noteID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.h.Unshare(e.as(h2Owner), connect.NewRequest(&notesv1.UnshareRequest{NoteId: h2ID(noteID), ShareId: shareID})); err != nil {
		t.Fatalf("unshare on a trashed note: %v", err)
	}
	_, err = e.h.Unshare(e.as(h2Owner), connect.NewRequest(&notesv1.UnshareRequest{NoteId: h2ID(noteID), ShareId: shareID}))
	notFound(err)
}

func TestShareListSharedWithMe(t *testing.T) {
	e := h2Setup(t)
	book := e.notebook(t, h2Owner, false)
	inBook := e.note(t, h2Owner, &book, false)
	direct := e.note(t, h2Owner, nil, false)
	mine := e.note(t, h2Alice, nil, false)
	for _, req := range []*notesv1.ShareNoteRequest{
		{NoteId: h2ID(direct), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Alice},
	} {
		if _, err := e.h.ShareNote(e.as(h2Owner), connect.NewRequest(req)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := e.h.ShareNote(e.as(h2Alice), connect.NewRequest(&notesv1.ShareNoteRequest{
		NoteId: h2ID(mine), Subject: notesv1.ShareSubject_SHARE_SUBJECT_FAMILY,
	})); err != nil {
		t.Fatal(err)
	}
	if _, err := e.h.ShareNotebook(e.as(h2Owner), connect.NewRequest(&notesv1.ShareNotebookRequest{
		NotebookId: h2ID(book), Subject: notesv1.ShareSubject_SHARE_SUBJECT_MEMBER, MemberUserId: h2Alice,
	})); err != nil {
		t.Fatal(err)
	}
	resp, err := e.h.ListSharedWithMe(e.as(h2Alice), connect.NewRequest(&notesv1.ListSharedWithMeRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{}
	for _, n := range resp.Msg.GetNotes() {
		ids[n.GetId()] = true
		if n.GetCanEdit() || !n.GetShared() {
			t.Fatalf("shared note %v", n)
		}
	}
	if len(ids) != 2 || !ids[h2ID(inBook)] || !ids[h2ID(direct)] {
		t.Fatalf("shared notes = %v", resp.Msg.GetNotes())
	}
	if len(resp.Msg.GetNotebooks()) != 1 || resp.Msg.GetNotebooks()[0].GetNoteCount() != 1 {
		t.Fatalf("shared notebooks = %v", resp.Msg.GetNotebooks())
	}
	paged, err := e.h.ListSharedWithMe(e.as(h2Alice), connect.NewRequest(&notesv1.ListSharedWithMeRequest{PageSize: 1}))
	if err != nil || len(paged.Msg.GetNotes()) != 1 {
		t.Fatalf("page of one = %v, %v", paged, err)
	}
}

func TestShareParseIDFollowsJava(t *testing.T) {
	for raw, want := range map[string]int64{
		"42": 42, " +42\t": 42, "-7": -7, "٤٢": 42, "9223372036854775807": 9223372036854775807,
		"-9223372036854775808": -9223372036854775808,
	} {
		got, err := h2ParseID(raw, "note_id")
		if err != nil || got != want {
			t.Fatalf("h2ParseID(%q) = %d, %v, want %d", raw, got, err, want)
		}
	}
	for _, raw := range []string{"", " ", "+", "-", "x", "1x", "9223372036854775808", "1 2", " 12", "𝟏"} {
		if _, err := h2ParseID(raw, "note_id"); err == nil {
			t.Fatalf("h2ParseID(%q) accepted", raw)
		}
	}
}
