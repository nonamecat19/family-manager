package members

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/services/recipes/db"
)

const (
	testFamily = "00000000-0000-4000-8000-000000000001"
	testUser   = "00000000-0000-4000-8000-000000000002"
)

type fakeQuerier struct {
	db.Querier
	revisions map[string]db.GetMemberRevisionRow
	err       error
}

func newFake() *fakeQuerier {
	return &fakeQuerier{revisions: map[string]db.GetMemberRevisionRow{}}
}

func key(family, user pgtype.UUID) string {
	return pgconv.UUIDString(family) + "/" + pgconv.UUIDString(user)
}

func (f *fakeQuerier) ApplyMemberRevision(_ context.Context, arg db.ApplyMemberRevisionParams) (int64, error) {
	if f.err != nil {
		return 0, f.err
	}
	k := key(arg.FamilyID, arg.UserID)
	if current, ok := f.revisions[k]; ok && current.Revision >= arg.Revision {
		return 0, nil
	}
	f.revisions[k] = db.GetMemberRevisionRow{Revision: arg.Revision, Removed: arg.Removed}
	return 1, nil
}

func (f *fakeQuerier) state(t *testing.T) (db.GetMemberRevisionRow, bool) {
	t.Helper()
	row, ok := f.revisions[key(pgconv.MustUUID(testFamily), pgconv.MustUUID(testUser))]
	return row, ok
}

func joined(t *testing.T, revision int64) []byte {
	t.Helper()
	b, err := proto.Marshal(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: testUser, Revision: revision})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func removed(t *testing.T, revision int64) []byte {
	t.Helper()
	b, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: testFamily, UserId: testUser, Revision: revision})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func apply(t *testing.T, p *Projection, subject events.Subject, payload []byte) {
	t.Helper()
	if err := p.Handle(context.Background(), subject, payload); err != nil {
		t.Fatalf("handle %s: %v", subject, err)
	}
}

func TestRemovalIsRecorded(t *testing.T) {
	q := newFake()
	p := New(q, nil)
	apply(t, p, events.SubjectFamilyMemberJoined, joined(t, 3))
	apply(t, p, events.SubjectFamilyMemberRemoved, removed(t, 4))

	row, ok := q.state(t)
	if !ok || !row.Removed || row.Revision != 4 {
		t.Fatalf("state = %+v, %v, want removed at 4", row, ok)
	}
}

func TestLateJoinDoesNotUndoANewerRemoval(t *testing.T) {
	q := newFake()
	p := New(q, nil)
	apply(t, p, events.SubjectFamilyMemberRemoved, removed(t, 4))
	apply(t, p, events.SubjectFamilyMemberJoined, joined(t, 3))
	apply(t, p, events.SubjectFamilyMemberRemoved, removed(t, 4))

	row, _ := q.state(t)
	if !row.Removed || row.Revision != 4 {
		t.Fatalf("state = %+v, want removed at 4", row)
	}
}

func TestLateRemovalDoesNotEndANewerMembership(t *testing.T) {
	q := newFake()
	p := New(q, nil)
	apply(t, p, events.SubjectFamilyMemberJoined, joined(t, 5))
	apply(t, p, events.SubjectFamilyMemberRemoved, removed(t, 4))

	row, _ := q.state(t)
	if row.Removed || row.Revision != 5 {
		t.Fatalf("state = %+v, want joined at 5", row)
	}
}

func TestUnrevisionedAndMalformedEventsAreAckedWithoutWriting(t *testing.T) {
	q := newFake()
	p := New(q, nil)
	apply(t, p, events.SubjectFamilyMemberRemoved, removed(t, 0))
	apply(t, p, events.SubjectFamilyMemberRemoved, []byte("not a proto"))
	bad, err := proto.Marshal(&familyv1.MemberRemovedEvent{FamilyId: "nope", UserId: testUser, Revision: 2})
	if err != nil {
		t.Fatal(err)
	}
	apply(t, p, events.SubjectFamilyMemberRemoved, bad)

	if len(q.revisions) != 0 {
		t.Fatalf("revisions = %v, want none", q.revisions)
	}
}

func TestWriteFailureNacks(t *testing.T) {
	q := newFake()
	q.err = pgx.ErrTxClosed
	p := New(q, nil)

	err := p.Handle(context.Background(), events.SubjectFamilyMemberRemoved, removed(t, 4))
	if !errors.Is(err, pgx.ErrTxClosed) {
		t.Fatalf("err = %v, want the store failure so the message is redelivered", err)
	}
}

type recordingBus struct {
	subjects []events.Subject
	durables []string
}

func (b *recordingBus) Subscribe(_ context.Context, subject events.Subject, durable string, _ events.Handler) (func(), error) {
	b.subjects = append(b.subjects, subject)
	b.durables = append(b.durables, durable)
	return func() {}, nil
}

func TestSubscribesToJoinsAndRemovals(t *testing.T) {
	bus := &recordingBus{}
	stop, err := New(newFake(), nil).Subscribe(context.Background(), bus)
	if err != nil {
		t.Fatal(err)
	}
	stop()
	if len(bus.subjects) != 2 || bus.subjects[0] != events.SubjectFamilyMemberJoined ||
		bus.subjects[1] != events.SubjectFamilyMemberRemoved {
		t.Fatalf("subjects = %v", bus.subjects)
	}
	if len(bus.durables) != 2 || bus.durables[0] != "recipes-members-joined" || bus.durables[1] != "recipes-members-removed" {
		t.Fatalf("durables = %v", bus.durables)
	}
}

func TestSkippedEventsAreLoggedAndAcked(t *testing.T) {
	bad := func(ev proto.Message) []byte {
		b, err := proto.Marshal(ev)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	cases := []struct {
		name    string
		payload []byte
		want    string
	}{
		{"bad payload", []byte{0xff}, `level=ERROR msg="member event: bad payload" subject=family.member.joined error=`},
		{"family id", bad(&familyv1.MemberJoinedEvent{FamilyId: "f", UserId: testUser, Revision: 1}),
			`level=ERROR msg="member event: family id is not a uuid" subject=family.member.joined` + "\n"},
		{"user id", bad(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: "u", Revision: 1}),
			`level=ERROR msg="member event: user id is not a uuid" subject=family.member.joined` + "\n"},
		{"revision", bad(&familyv1.MemberJoinedEvent{FamilyId: testFamily, UserId: testUser}),
			`level=WARN msg="member event: revision is not positive, skipped" subject=family.member.joined revision=0` + "\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var out bytes.Buffer
			log := slog.New(slog.NewTextHandler(&out, &slog.HandlerOptions{
				ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
					if a.Key == slog.TimeKey {
						return slog.Attr{}
					}
					return a
				},
			}))
			q := newFake()
			if err := New(q, log).Handle(context.Background(), events.SubjectFamilyMemberJoined, c.payload); err != nil {
				t.Fatalf("err = %v, want the event acked", err)
			}
			if !strings.HasPrefix(out.String(), c.want) {
				t.Fatalf("log = %q, want prefix %q", out.String(), c.want)
			}
			if _, ok := q.state(t); ok {
				t.Fatal("a skipped event was applied")
			}
		})
	}
}
