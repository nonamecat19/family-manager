package projection

import (
	"context"
	"errors"
	"log/slog"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/finance/db"
	"github.com/nnc/family-manager/services/finance/internal/store"
)

const (
	testFamily = "00000000-0000-4000-8000-000000000001"
	testUser   = "00000000-0000-4000-8000-000000000002"
)

type fakeQuerier struct {
	db.Querier
	rows      map[string]db.FinanceMember
	revisions map[string]memberRevision
	calls     []string
	timeout   string
	lockedAt  []string
}

func (f *fakeQuerier) GetLockTimeout(context.Context) (string, error) { return f.timeout, nil }

func (f *fakeQuerier) SetLockTimeout(_ context.Context, value string) error {
	f.timeout = value
	return nil
}

type direct struct{ q db.Querier }

func (d direct) InTx(_ context.Context, fn func(db.Querier) error) error { return fn(d.q) }

func (f *fakeQuerier) LockMember(_ context.Context, arg db.LockMemberParams) error {
	f.calls = append(f.calls, "lock "+key(arg.FamilyID, arg.UserID))
	f.lockedAt = append(f.lockedAt, f.timeout)
	return nil
}

type memberRevision struct {
	revision int64
	removed  bool
}

func newFake() *fakeQuerier {
	return &fakeQuerier{rows: map[string]db.FinanceMember{}, revisions: map[string]memberRevision{}, timeout: "0"}
}

func key(family, user pgtype.UUID) string {
	return pgconv.UUIDString(family) + "/" + pgconv.UUIDString(user)
}

func (f *fakeQuerier) GetMember(_ context.Context, arg db.GetMemberParams) (db.FinanceMember, error) {
	m, ok := f.rows[key(arg.FamilyID, arg.UserID)]
	if !ok {
		return db.FinanceMember{}, pgx.ErrNoRows
	}
	return m, nil
}

func (f *fakeQuerier) ApplyMemberJoined(_ context.Context, arg db.ApplyMemberJoinedParams) (int64, error) {
	k := key(arg.FamilyID, arg.UserID)
	if current, ok := f.revisions[k]; ok && current.revision >= arg.Revision {
		return 0, nil
	}
	f.revisions[k] = memberRevision{revision: arg.Revision}
	m := f.rows[k]
	if m.FamilyID.Valid {
		m.Role = arg.Role
		m.Status = "active"
	} else {
		m = db.FinanceMember{
			FamilyID: arg.FamilyID, UserID: arg.UserID,
			AvatarColorStep: int32(len(f.rows) % 8), Role: arg.Role, Status: "active",
		}
	}
	f.rows[k] = m
	return 1, nil
}

func (f *fakeQuerier) ApplyMemberRemoved(_ context.Context, arg db.ApplyMemberRemovedParams) (int64, error) {
	k := key(arg.FamilyID, arg.UserID)
	f.calls = append(f.calls, "remove "+k)
	if current, ok := f.revisions[k]; ok && current.revision >= arg.Revision {
		return 0, nil
	}
	f.revisions[k] = memberRevision{revision: arg.Revision, removed: true}
	delete(f.rows, k)
	return 1, nil
}

func joinedPayload(t *testing.T, role familyv1.Role, revision int64) []byte {
	t.Helper()
	b, err := proto.Marshal(&familyv1.MemberJoinedEvent{
		FamilyId: testFamily, UserId: testUser, Role: role,
		Revision: revision,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return b
}

func TestJoinedCreatesTheMember(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)

	if err := m.Handle(context.Background(), events.SubjectFamilyMemberJoined,
		joinedPayload(t, familyv1.Role_ROLE_ADMIN, 1)); err != nil {
		t.Fatalf("handle: %v", err)
	}

	row, ok := q.rows[key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))]
	if !ok {
		t.Fatal("no member row was written")
	}
	if row.Role != "owner" {
		t.Errorf("role = %q, want owner", row.Role)
	}
	if row.Status != "active" {
		t.Errorf("status = %q, want active", row.Status)
	}
}

func TestJoinedTwiceKeepsTheName(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	ctx := context.Background()
	payload := joinedPayload(t, familyv1.Role_ROLE_MEMBER, 1)

	if err := m.Handle(ctx, events.SubjectFamilyMemberJoined, payload); err != nil {
		t.Fatalf("handle: %v", err)
	}
	k := key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))
	row := q.rows[k]
	row.DisplayName = "Олена"
	row.Initial = "О"
	q.rows[k] = row

	if err := m.Handle(ctx, events.SubjectFamilyMemberJoined, payload); err != nil {
		t.Fatalf("handle (again): %v", err)
	}
	if got := q.rows[k].DisplayName; got != "Олена" {
		t.Errorf("display name = %q, want it kept", got)
	}
}

func TestRemovedDeletesTheMember(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	ctx := context.Background()

	if err := m.Handle(ctx, events.SubjectFamilyMemberJoined,
		joinedPayload(t, familyv1.Role_ROLE_MEMBER, 1)); err != nil {
		t.Fatalf("handle: %v", err)
	}
	payload, err := proto.Marshal(&familyv1.MemberRemovedEvent{
		FamilyId: testFamily, UserId: testUser,
		Revision: 2,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if err := m.Handle(ctx, events.SubjectFamilyMemberRemoved, payload); err != nil {
		t.Fatalf("handle removed: %v", err)
	}
	if len(q.rows) != 0 {
		t.Errorf("rows = %v, want the member gone", q.rows)
	}
	member := testFamily + "/" + testUser
	want := []string{"lock " + member, "lock " + member, "remove " + member}
	if len(q.calls) != len(want) {
		t.Fatalf("calls = %v, want %v", q.calls, want)
	}
	for i := range want {
		if q.calls[i] != want[i] {
			t.Fatalf("calls = %v, want %v", q.calls, want)
		}
	}
	for _, timeout := range q.lockedAt {
		if timeout != store.MemberLockTimeout {
			t.Fatalf("lock taken with lock_timeout %q, want %q", timeout, store.MemberLockTimeout)
		}
	}
	if q.timeout != "0" {
		t.Fatalf("lock_timeout left at %q, want it restored", q.timeout)
	}
}

func TestStaleJoinAfterNewerJoinIsIgnored(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	ctx := context.Background()

	for _, revision := range []int64{2, 1} {
		if err := m.Handle(ctx, events.SubjectFamilyMemberJoined,
			joinedPayload(t, familyv1.Role_ROLE_ADMIN, revision)); err != nil {
			t.Fatalf("handle revision %d: %v", revision, err)
		}
	}
	k := key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))
	if got := q.revisions[k].revision; got != 2 {
		t.Errorf("revision = %d, want 2", got)
	}
	if got := q.rows[k].Role; got != "owner" {
		t.Errorf("role = %q, want owner", got)
	}
}

func TestRemovalTombstoneRejectsDuplicateAndStaleJoin(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	ctx := context.Background()

	removedPayload, err := proto.Marshal(&familyv1.MemberRemovedEvent{
		FamilyId: testFamily, UserId: testUser, Revision: 3,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, event := range []struct {
		subject events.Subject
		payload []byte
	}{{events.SubjectFamilyMemberRemoved, removedPayload}, {events.SubjectFamilyMemberRemoved, removedPayload}, {events.SubjectFamilyMemberJoined, joinedPayload(t, familyv1.Role_ROLE_MEMBER, 2)}} {
		if err := m.Handle(ctx, event.subject, event.payload); err != nil {
			t.Fatalf("handle %s: %v", event.subject, err)
		}
	}
	k := key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))
	if _, ok := q.rows[k]; ok {
		t.Fatal("stale join restored a removed member")
	}
	if got := q.revisions[k]; got.revision != 3 || !got.removed {
		t.Errorf("tombstone = %#v, want revision 3 removed", got)
	}
}

func TestJoinAfterRemovalWithNewerRevisionRestoresMember(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	ctx := context.Background()
	removedPayload, err := proto.Marshal(&familyv1.MemberRemovedEvent{
		FamilyId: testFamily, UserId: testUser, Revision: 3,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if err := m.Handle(ctx, events.SubjectFamilyMemberRemoved, removedPayload); err != nil {
		t.Fatalf("remove: %v", err)
	}
	if err := m.Handle(ctx, events.SubjectFamilyMemberJoined,
		joinedPayload(t, familyv1.Role_ROLE_MEMBER, 4)); err != nil {
		t.Fatalf("join: %v", err)
	}
	k := key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))
	if _, ok := q.rows[k]; !ok {
		t.Fatal("newer join did not restore member")
	}
	if got := q.revisions[k]; got.revision != 4 || got.removed {
		t.Errorf("revision = %#v, want active revision 4", got)
	}
}

func TestUnparseablePayloadIsAcked(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	if err := m.Handle(context.Background(), events.SubjectFamilyMemberJoined,
		[]byte{0xff, 0xff, 0xff}); err != nil {
		t.Errorf("err = %v, want nil so the message is acked", err)
	}
	if len(q.rows) != 0 {
		t.Error("a bad payload wrote a row")
	}
}

func TestWriteFailureNacks(t *testing.T) {
	q := &failingQuerier{}
	m := NewMembers(direct{q}, nil)
	err := m.Handle(context.Background(), events.SubjectFamilyMemberJoined,
		joinedPayload(t, familyv1.Role_ROLE_MEMBER, 1))
	if err == nil {
		t.Fatal("err = nil, want the message nacked")
	}
	if !errors.Is(err, errBoom) {
		t.Errorf("err = %v, want it to wrap the store failure", err)
	}
}

var errBoom = errors.New("boom")

type failingQuerier struct{ db.Querier }

func (f *failingQuerier) GetMember(context.Context, db.GetMemberParams) (db.FinanceMember, error) {
	return db.FinanceMember{}, pgx.ErrNoRows
}

func (f *failingQuerier) LockMember(context.Context, db.LockMemberParams) error { return nil }

func (f *failingQuerier) GetLockTimeout(context.Context) (string, error) { return "0", nil }

func (f *failingQuerier) SetLockTimeout(context.Context, string) error { return nil }

func (f *failingQuerier) ApplyMemberJoined(context.Context, db.ApplyMemberJoinedParams) (int64, error) {
	return 0, errBoom
}

type recordedLog struct {
	level slog.Level
	msg   string
	attrs map[string]string
}

type recordingHandler struct{ logs *[]recordedLog }

func (h recordingHandler) Enabled(context.Context, slog.Level) bool { return true }

func (h recordingHandler) Handle(_ context.Context, r slog.Record) error {
	attrs := map[string]string{}
	r.Attrs(func(a slog.Attr) bool {
		attrs[a.Key] = a.Value.String()
		return true
	})
	*h.logs = append(*h.logs, recordedLog{level: r.Level, msg: r.Message, attrs: attrs})
	return nil
}

func (h recordingHandler) WithAttrs([]slog.Attr) slog.Handler { return h }

func (h recordingHandler) WithGroup(string) slog.Handler { return h }

func TestSkippedEventsAreAckedAndLogged(t *testing.T) {
	marshal := func(m proto.Message) []byte {
		b, err := proto.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	cases := []struct {
		name    string
		subject events.Subject
		payload []byte
		want    recordedLog
	}{
		{"joined bad payload", events.SubjectFamilyMemberJoined, []byte{0xff, 0xff, 0xff},
			recordedLog{slog.LevelError, "member joined: bad payload", map[string]string{"error": "*"}}},
		{"removed bad payload", events.SubjectFamilyMemberRemoved, []byte{0xff, 0xff, 0xff},
			recordedLog{slog.LevelError, "member removed: bad payload", map[string]string{"error": "*"}}},
		{"joined bad family", events.SubjectFamilyMemberJoined,
			marshal(&familyv1.MemberJoinedEvent{FamilyId: "nope", UserId: testUser, Revision: 1}),
			recordedLog{slog.LevelError, "member joined: ids are not uuids", map[string]string{"family_id": "nope", "user_id": testUser}}},
		{"joined bad user", events.SubjectFamilyMemberJoined,
			marshal(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: "nope", Revision: 1}),
			recordedLog{slog.LevelError, "member joined: ids are not uuids", map[string]string{"family_id": testFamily, "user_id": "nope"}}},
		{"removed bad user", events.SubjectFamilyMemberRemoved,
			marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, UserId: "nope", Revision: 1}),
			recordedLog{slog.LevelError, "member removed: ids are not uuids", map[string]string{"family_id": testFamily, "user_id": "nope"}}},
		{"joined zero revision", events.SubjectFamilyMemberJoined,
			marshal(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: testUser}),
			recordedLog{slog.LevelError, "member joined: revision is not positive", map[string]string{"revision": "0"}}},
		{"removed negative revision", events.SubjectFamilyMemberRemoved,
			marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, UserId: testUser, Revision: -2}),
			recordedLog{slog.LevelError, "member removed: revision is not positive", map[string]string{"revision": "-2"}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var logs []recordedLog
			q := newFake()
			m := NewMembers(direct{q}, slog.New(recordingHandler{&logs}))
			if err := m.Handle(context.Background(), c.subject, c.payload); err != nil {
				t.Fatalf("err = %v, want nil so the message is acked", err)
			}
			if len(q.calls) != 0 || len(q.rows) != 0 {
				t.Fatalf("a skipped event touched the store: %v", q.calls)
			}
			if len(logs) != 1 {
				t.Fatalf("logs = %+v, want one line", logs)
			}
			got := logs[0]
			if got.level != c.want.level || got.msg != c.want.msg || len(got.attrs) != len(c.want.attrs) {
				t.Fatalf("log = %+v, want %+v", got, c.want)
			}
			for k, v := range c.want.attrs {
				if a, ok := got.attrs[k]; !ok || (v != "*" && a != v) {
					t.Fatalf("log attr %s = %q, want %q (%+v)", k, a, v, got)
				}
			}
		})
	}
}

func TestEmptyUserIDReachesTheStoreAsNull(t *testing.T) {
	q := newFake()
	m := NewMembers(direct{q}, nil)
	removed, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, Revision: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removed); err != nil {
		t.Fatal(err)
	}
	want := []string{"lock " + testFamily + "/", "remove " + testFamily + "/"}
	if len(q.calls) != 2 || q.calls[0] != want[0] || q.calls[1] != want[1] {
		t.Fatalf("calls = %v, want %v", q.calls, want)
	}
}

func TestProjectedLogLines(t *testing.T) {
	var logs []recordedLog
	q := newFake()
	m := NewMembers(direct{q}, slog.New(recordingHandler{&logs}))
	if err := m.Handle(context.Background(), events.SubjectFamilyMemberJoined,
		joinedPayload(t, familyv1.Role_ROLE_MEMBER, 1)); err != nil {
		t.Fatal(err)
	}
	removed, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, UserId: testUser, Revision: 2})
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removed); err != nil {
		t.Fatal(err)
	}
	if err := m.Handle(context.Background(), events.Subject("family.member.updated"), removed); err != nil {
		t.Fatal(err)
	}
	if len(logs) != 1 || logs[0].level != slog.LevelInfo || logs[0].msg != "member projected" ||
		len(logs[0].attrs) != 1 || logs[0].attrs["user_id"] != testUser {
		t.Fatalf("logs = %+v, want one info line for the join only", logs)
	}
}

type recordingBus struct{ durables map[events.Subject]string }

func (b *recordingBus) Subscribe(_ context.Context, subject events.Subject, durable string, _ events.Handler) (func(), error) {
	b.durables[subject] = durable
	return func() {}, nil
}

func TestSubscribeDurables(t *testing.T) {
	bus := &recordingBus{durables: map[events.Subject]string{}}
	stop, err := NewMembers(direct{newFake()}, nil).Subscribe(context.Background(), bus)
	if err != nil {
		t.Fatal(err)
	}
	stop()
	want := map[events.Subject]string{
		events.SubjectFamilyMemberJoined:  "finance-members-joined",
		events.SubjectFamilyMemberRemoved: "finance-members-removed",
	}
	if len(bus.durables) != len(want) {
		t.Fatalf("durables = %v, want %v", bus.durables, want)
	}
	for s, d := range want {
		if bus.durables[s] != d {
			t.Fatalf("durables = %v, want %v", bus.durables, want)
		}
	}
}
