package members

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"google.golang.org/protobuf/encoding/protowire"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	"github.com/nnc/family-manager/services/notes/internal/access"
)

const (
	familyText = "22222222-2222-2222-2222-222222222222"
	userText   = "33333333-3333-3333-3333-333333333333"
)

var (
	family = pgconv.MustUUID(familyText)
	member = pgconv.MustUUID(userText)
	owner  = pgconv.MustUUID("11111111-1111-1111-1111-111111111111")
	third  = pgconv.MustUUID("44444444-4444-4444-4444-444444444444")
)

func joinedPayload(fam, user pgtype.UUID, revision int64) []byte {
	return encode(fam, user, revision, revision, time.Now(), true)
}

func removedPayload(fam, user pgtype.UUID, revision int64) []byte {
	return removedAt(fam, user, revision, time.Now())
}

func removedAt(fam, user pgtype.UUID, revision int64, at time.Time) []byte {
	return encode(fam, user, revision, revision-1, at, false)
}

func encode(fam, user pgtype.UUID, revision, generation int64, at time.Time, joined bool) []byte {
	var b []byte
	b = protowire.AppendTag(b, 1, protowire.BytesType)
	b = protowire.AppendString(b, pgconv.UUIDString(fam))
	b = protowire.AppendTag(b, 2, protowire.BytesType)
	b = protowire.AppendString(b, pgconv.UUIDString(user))
	if joined {
		b = protowire.AppendTag(b, 3, protowire.VarintType)
		b = protowire.AppendVarint(b, 2)
	} else {
		b = protowire.AppendTag(b, 3, protowire.BytesType)
		b = protowire.AppendString(b, "9b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d")
	}
	var ts []byte
	ts = protowire.AppendTag(ts, 1, protowire.VarintType)
	ts = protowire.AppendVarint(ts, uint64(at.Unix()))
	ts = protowire.AppendTag(ts, 2, protowire.VarintType)
	ts = protowire.AppendVarint(ts, uint64(at.Nanosecond()))
	b = protowire.AppendTag(b, 4, protowire.BytesType)
	b = protowire.AppendBytes(b, ts)
	b = protowire.AppendTag(b, 5, protowire.VarintType)
	b = protowire.AppendVarint(b, uint64(revision))
	b = protowire.AppendTag(b, 6, protowire.VarintType)
	b = protowire.AppendVarint(b, uint64(generation))
	return b
}

func TestReadsTheJoinedFields(t *testing.T) {
	ev, err := ParseEvent(joinedPayload(family, member, 7))
	if err != nil {
		t.Fatal(err)
	}
	if ev.FamilyID != familyText || ev.UserID != userText || ev.Revision != 7 || ev.OccurredAt == nil {
		t.Fatalf("got %+v", ev)
	}
}

func TestReadsTheRemovedFieldsAndSkipsTheRemover(t *testing.T) {
	at := time.Date(2026, 12, 9, 10, 15, 30, 123456789, time.UTC)
	ev, err := ParseEvent(removedAt(family, member, 9, at))
	if err != nil {
		t.Fatal(err)
	}
	if ev.UserID != userText || ev.Revision != 9 || !ev.OccurredAt.Equal(at) {
		t.Fatalf("got %+v", ev)
	}
}

func TestAnEmptyPayloadHasNoRevision(t *testing.T) {
	ev, err := ParseEvent(nil)
	if err != nil || ev.Revision != 0 || ev.OccurredAt != nil {
		t.Fatalf("got %+v %v", ev, err)
	}
}

func TestRefusesATruncatedPayload(t *testing.T) {
	if _, err := ParseEvent(joinedPayload(family, member, 7)[:10]); !errors.Is(err, ErrBadPayload) {
		t.Fatalf("got %v", err)
	}
}

func TestParseSkipsMismatchedWireTypesAndStopsAtAnEndGroup(t *testing.T) {
	var b []byte
	b = protowire.AppendTag(b, 1, protowire.VarintType)
	b = protowire.AppendVarint(b, 5)
	b = protowire.AppendTag(b, 5, protowire.BytesType)
	b = protowire.AppendString(b, "x")
	b = protowire.AppendTag(b, 2, protowire.BytesType)
	b = protowire.AppendString(b, userText)
	b = protowire.AppendTag(b, 9, protowire.EndGroupType)
	b = protowire.AppendTag(b, 5, protowire.VarintType)
	b = protowire.AppendVarint(b, 4)
	ev, err := ParseEvent(b)
	if err != nil {
		t.Fatal(err)
	}
	if ev.FamilyID != "" || ev.UserID != userText || ev.Revision != 0 {
		t.Fatalf("got %+v", ev)
	}
	bad := protowire.AppendTag(nil, 1, protowire.BytesType)
	bad = protowire.AppendBytes(bad, []byte{0xff, 0xfe})
	if _, err := ParseEvent(bad); !errors.Is(err, ErrBadPayload) {
		t.Fatalf("invalid UTF-8: %v", err)
	}
}

func TestAnOccurredAtOutsideTheJavaRangeIsRetriedNotDropped(t *testing.T) {
	var ts []byte
	ts = protowire.AppendTag(ts, 1, protowire.VarintType)
	ts = protowire.AppendVarint(ts, uint64(instantMaxSecond+1))
	var b []byte
	b = protowire.AppendTag(b, 4, protowire.BytesType)
	b = protowire.AppendBytes(b, ts)
	_, err := ParseEvent(b)
	if !errors.Is(err, errInstantRange) || errors.Is(err, ErrBadPayload) {
		t.Fatalf("got %v", err)
	}
	p := NewProjection(nil, nil)
	if err := p.Handle(context.Background(), events.SubjectFamilyMemberJoined, b); err == nil {
		t.Fatal("Java threw a DateTimeException here, which naks the message")
	}
	if at, err := javaInstant(5, -1); err != nil || !at.Equal(time.Unix(4, 999999999)) {
		t.Fatalf("negative nanos: %v %v", at, err)
	}
}

func TestJavaUUIDAcceptsWhatUUIDFromStringAccepts(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{userText, userText},
		{strings.ToUpper("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"), "6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60"},
		{"1-1-1-1-1", "00000001-0001-0001-0001-000000000001"},
		{"+1-2-3-4-5", "00000001-0002-0003-0004-000000000005"},
		{"-1-0-0-0-0", ""},
		{"1--1-1-1", ""},
		{"0-0-0-0--1", ""},
		{"0-0-0-0-+fFfFfFfFfFfF", "00000000-0000-0000-0000-ffffffffffff"},
		{"123456789-0-0-0-0", "23456789-0000-0000-0000-000000000000"},
		{"١-٢-٣-٤-٥", "00000001-0002-0003-0004-000000000005"},
		{"ａ-0-0-0-0", "0000000a-0000-0000-0000-000000000000"},
		{"", ""},
		{"not-a-uuid", ""},
		{"1-1-1-1-1-1", ""},
		{"1-1-1-1", ""},
		{"g-0-0-0-0", ""},
		{"+-0-0-0-0", ""},
		{"00000000-0000-0000-0000-0000000000000", ""},
		{"8000000000000000-0-0-0-0", ""},
	}
	for _, c := range cases {
		got, ok := JavaUUID(c.in)
		if c.want == "" {
			if ok {
				t.Errorf("JavaUUID(%q) = %s, want a refusal", c.in, pgconv.UUIDString(got))
			}
			continue
		}
		if !ok || pgconv.UUIDString(got) != c.want {
			t.Errorf("JavaUUID(%q) = %s %v, want %s", c.in, pgconv.UUIDString(got), ok, c.want)
		}
	}
}

func TestJDBCRoundsNanosToMicros(t *testing.T) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	cases := map[int]int{1499: 1000, 1500: 2000, 999999: 1000000, 0: 0, 499: 0, 500: 1000}
	for in, want := range cases {
		if got := jdbcMicros(base.Add(time.Duration(in))); !got.Equal(base.Add(time.Duration(want))) {
			t.Errorf("%dns -> %v, want %dns", in, got.Sub(base), want)
		}
	}
}

func TestATokenIsAcceptedWhenNoRevisionIsRecorded(t *testing.T) {
	ctx, pool, _ := setup(t)
	assertEnded(ctx, t, pool, member, 0, false)
}

func TestRemovalRefusesTheTokenIssuedBeforeIt(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	assertEnded(ctx, t, pool, member, 2, false)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	assertEnded(ctx, t, pool, member, 2, true)
	assertEnded(ctx, t, pool, member, 0, true)
}

func TestATokenIssuedAfterRejoiningIsAccepted(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	assertEnded(ctx, t, pool, member, 2, true)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	assertEnded(ctx, t, pool, member, 4, false)
}

func TestALateJoinDoesNotUndoANewerRemoval(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	assertEnded(ctx, t, pool, member, 2, true)
}

func TestALateRemovalDoesNotRefuseTheRejoinedMember(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	assertEnded(ctx, t, pool, member, 4, false)
}

func TestARemovalInAnotherFamilyDoesNotTouchThisOne(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(pgconv.MustUUID("99999999-9999-9999-9999-999999999999"), member, 3))
	assertEnded(ctx, t, pool, member, 1, false)
}

func TestMalformedEventsAreDropped(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, []byte{0x0a, 0x05, 'x'})
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 0))
	handle(ctx, t, p, events.SubjectFamilyMemberInvited, removedPayload(family, member, 9))
	var b []byte
	b = protowire.AppendTag(b, 1, protowire.BytesType)
	b = protowire.AppendString(b, "family")
	b = protowire.AppendTag(b, 5, protowire.VarintType)
	b = protowire.AppendVarint(b, 9)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, b)
	assertEnded(ctx, t, pool, member, 1, false)
	var rows int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM notes_member_revisions`).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 0 {
		t.Fatalf("%d revisions recorded", rows)
	}
}

func TestALenientJavaUUIDIsRecordedAsJavaParsedIt(t *testing.T) {
	ctx, pool, p := setup(t)
	var b []byte
	b = protowire.AppendTag(b, 1, protowire.BytesType)
	b = protowire.AppendString(b, "2-2-2-2-2")
	b = protowire.AppendTag(b, 2, protowire.BytesType)
	b = protowire.AppendString(b, strings.ToUpper(userText))
	b = protowire.AppendTag(b, 5, protowire.VarintType)
	b = protowire.AppendVarint(b, 3)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, b)
	assertEnded(ctx, t, pool, member, 0, false)
	if ended, err := (access.Membership{Conn: pool}).Ended(ctx, pgconv.MustUUID("00000002-0002-0002-0002-000000000002"), member, 0); err != nil || !ended {
		t.Fatalf("ended %v %v", ended, err)
	}
}

func TestRemovalDropsMemberSharesAndRejoiningDoesNotBringThemBack(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	note := insertNote(ctx, t, pool)
	notebook := insertNotebook(ctx, t, pool)
	share(ctx, t, pool, &note, nil, member, time.Now())
	share(ctx, t, pool, nil, &notebook, member, time.Now())
	share(ctx, t, pool, &note, nil, third, time.Now())
	if n := memberShares(ctx, t, pool, member); n != 2 {
		t.Fatalf("%d shares", n)
	}
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	if memberShares(ctx, t, pool, member) != 0 || memberShares(ctx, t, pool, third) != 1 {
		t.Fatalf("member %d third %d", memberShares(ctx, t, pool, member), memberShares(ctx, t, pool, third))
	}
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	if memberShares(ctx, t, pool, member) != 0 {
		t.Fatal("rejoining must not restore shares")
	}
	got, err := access.LoadNote(ctx, pool, family, member, access.Note{ID: note, Owner: owner})
	if err != nil || got.Visible {
		t.Fatalf("the removed member still sees the note: %+v %v", got, err)
	}
}

func TestRemovalLeavesFamilySharesAlone(t *testing.T) {
	ctx, pool, p := setup(t)
	note := insertNote(ctx, t, pool)
	share(ctx, t, pool, &note, nil, pgtype.UUID{}, time.Now())
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	var n int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM shares WHERE family_id = $1 AND subject = 2`, family).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("%d family shares", n)
	}
}

func TestSharingWithARemovedMemberIsRefused(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2))
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3))
	if !recordedRemoved(ctx, t, pool, family, member) {
		t.Fatal("a removed member must be refused")
	}
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	if recordedRemoved(ctx, t, pool, family, member) {
		t.Fatal("a rejoined member must be allowed")
	}
}

func TestARemovalInAnotherFamilyDoesNotBlockSharingHere(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedPayload(pgconv.MustUUID("99999999-9999-9999-9999-999999999999"), member, 3))
	if recordedRemoved(ctx, t, pool, family, member) {
		t.Fatal("refused because of another family")
	}
}

func TestALateRemovalStillDropsSharesGrantedBeforeIt(t *testing.T) {
	ctx, pool, p := setup(t)
	note := insertNote(ctx, t, pool)
	share(ctx, t, pool, &note, nil, member, time.Now())
	removedAtTime := time.Now().Add(time.Second)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedAt(family, member, 3, removedAtTime))
	if n := memberShares(ctx, t, pool, member); n != 0 {
		t.Fatalf("%d shares left", n)
	}
	assertEnded(ctx, t, pool, member, 4, false)
}

func TestALateRemovalKeepsSharesGrantedAfterRejoining(t *testing.T) {
	ctx, pool, p := setup(t)
	removedAtTime := time.Now().Add(-time.Minute)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	note := insertNote(ctx, t, pool)
	share(ctx, t, pool, &note, nil, member, time.Now())
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedAt(family, member, 3, removedAtTime))
	if n := memberShares(ctx, t, pool, member); n != 1 {
		t.Fatalf("%d shares", n)
	}
}

func TestALateRemovalComparesTheRoundedMicrosecond(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	note := insertNote(ctx, t, pool)
	granted := time.Date(2026, 12, 9, 10, 0, 0, 1000, time.UTC)
	share(ctx, t, pool, &note, nil, member, granted)
	handle(ctx, t, p, events.SubjectFamilyMemberRemoved, removedAt(family, member, 3, granted.Add(-499*time.Nanosecond)))
	if n := memberShares(ctx, t, pool, member); n != 0 {
		t.Fatalf("0.499µs before the grant rounds up to it and drops the share, %d left", n)
	}
}

func TestALateRemovalBeyondThePostgresRangeIsRetriedAndDeletesNothing(t *testing.T) {
	ctx, pool, p := setup(t)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 4))
	note := insertNote(ctx, t, pool)
	share(ctx, t, pool, &note, nil, member, time.Now())
	far := time.Unix(20_000_000_000_000, 0)
	if err := p.Handle(ctx, events.SubjectFamilyMemberRemoved, removedAt(family, member, 3, far)); err == nil {
		t.Fatal("Java failed this write, which naks the message")
	}
	if n := memberShares(ctx, t, pool, member); n != 1 {
		t.Fatalf("%d shares left", n)
	}
	assertEnded(ctx, t, pool, member, 4, false)
	handle(ctx, t, p, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 5))
}

func TestAJoinWaitsForTheMemberLock(t *testing.T) {
	ctx, pool, p := setup(t)
	holder, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(ctx) }()
	if err := access.LockMember(ctx, holder, family, member); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- p.Handle(ctx, events.SubjectFamilyMemberRemoved, removedPayload(family, member, 3)) }()
	select {
	case err := <-done:
		t.Fatalf("the removal did not wait: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	note := insertNoteTx(ctx, t, holder)
	if _, err := holder.Exec(ctx, `INSERT INTO shares (family_id, note_id, subject, member_user_id, permission,
		granted_by_user_id, version, created_at, updated_at) VALUES ($1, $2, 1, $3, 1, $4, 0, now(), now())`,
		family, note, member, owner); err != nil {
		t.Fatal(err)
	}
	if err := holder.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if n := memberShares(ctx, t, pool, member); n != 0 {
		t.Fatalf("a share committed while the removal waited must be dropped, %d left", n)
	}
}

func TestADatabaseFailureIsReturnedForRedelivery(t *testing.T) {
	ctx, pool, p := setup(t)
	pool.Close()
	if err := p.Handle(ctx, events.SubjectFamilyMemberJoined, joinedPayload(family, member, 2)); err == nil {
		t.Fatal("a failed write must be returned so the message is naked")
	}
}

func TestTheServiceStartsWhileTheBrokerIsDown(t *testing.T) {
	var attempts atomic.Int32
	s := NewSubscriber(NewProjection(nil, nil), func(ctx context.Context) (Bus, func(), error) {
		attempts.Add(1)
		return DialNATS("nats://127.0.0.1:1")(ctx)
	}, nil)
	started := time.Now()
	stop := s.Start(context.Background())
	if time.Since(started) > time.Second {
		t.Fatal("Start must not wait for the broker")
	}
	time.Sleep(200 * time.Millisecond)
	if s.Subscribed() {
		t.Fatal("subscribed without a broker")
	}
	stopped := make(chan struct{})
	go func() { stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(15 * time.Second):
		t.Fatal("stop hung")
	}
	if attempts.Load() == 0 {
		t.Fatal("never tried to connect")
	}
}

type failingBus struct{ calls atomic.Int32 }

func (b *failingBus) Subscribe(context.Context, events.Subject, string, events.Handler) (func(), error) {
	b.calls.Add(1)
	return nil, errors.New("no stream")
}

func TestASubscribeFailureClosesTheConnectionAndRetries(t *testing.T) {
	bus := &failingBus{}
	var closed atomic.Int32
	s := NewSubscriber(NewProjection(nil, nil), func(context.Context) (Bus, func(), error) {
		return bus, func() { closed.Add(1) }, nil
	}, nil)
	stop := s.Start(context.Background())
	deadline := time.Now().Add(5 * time.Second)
	for bus.calls.Load() < 2 && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	stop()
	if bus.calls.Load() < 2 || closed.Load() < 2 || s.Subscribed() {
		t.Fatalf("calls %d closed %d subscribed %v", bus.calls.Load(), closed.Load(), s.Subscribed())
	}
}

func TestProjectsMemberEventsOnceTheFamilyStreamExists(t *testing.T) {
	natsURL := os.Getenv("NOTES_TEST_NATS_URL")
	if natsURL == "" {
		t.Skip("NOTES_TEST_NATS_URL is not set")
	}
	ctx, pool, p := setup(t)
	nc, err := nats.Connect(natsURL)
	if err != nil {
		t.Fatal(err)
	}
	defer nc.Close()
	js, err := jetstream.New(nc)
	if err != nil {
		t.Fatal(err)
	}
	_ = js.DeleteStream(ctx, "FAMILY")
	t.Cleanup(func() { _ = js.DeleteStream(context.Background(), "FAMILY") })

	s := NewSubscriber(p, DialNATS(natsURL), nil)
	stop := s.Start(ctx)
	defer stop()
	if _, err := js.CreateStream(ctx, jetstream.StreamConfig{Name: "FAMILY", Subjects: []string{"family.>"}, Storage: jetstream.FileStorage}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, s.Subscribed, 60*time.Second)

	fam := pgconv.MustUUID("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60")
	user := pgconv.MustUUID("0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d")
	if _, err := js.Publish(ctx, string(events.SubjectFamilyMemberJoined), joinedPayload(fam, user, 2)); err != nil {
		t.Fatal(err)
	}
	if _, err := js.Publish(ctx, string(events.SubjectFamilyMemberRemoved), removedPayload(fam, user, 3)); err != nil {
		t.Fatal(err)
	}
	var revision int64
	waitFor(t, func() bool {
		var removed bool
		err := pool.QueryRow(ctx, `SELECT revision, removed FROM notes_member_revisions WHERE family_id = $1 AND user_id = $2`,
			fam, user).Scan(&revision, &removed)
		return err == nil && removed
	}, 30*time.Second)
	if revision != 3 {
		t.Fatalf("revision %d", revision)
	}
	for _, durable := range []string{DurableJoined, DurableRemoved} {
		c, err := js.Consumer(ctx, "FAMILY", durable)
		if err != nil {
			t.Fatalf("consumer %s: %v", durable, err)
		}
		cfg := c.CachedInfo().Config
		if cfg.MaxDeliver != 5 || cfg.MaxAckPending != 1000 || cfg.AckPolicy != jetstream.AckExplicitPolicy {
			t.Fatalf("consumer %s: %+v", durable, cfg)
		}
	}
}

func waitFor(t *testing.T, cond func() bool, limit time.Duration) {
	t.Helper()
	deadline := time.Now().Add(limit)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("condition not met within %v", limit)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func handle(ctx context.Context, t *testing.T, p *Projection, subject events.Subject, payload []byte) {
	t.Helper()
	if err := p.Handle(ctx, subject, payload); err != nil {
		t.Fatal(err)
	}
}

func assertEnded(ctx context.Context, t *testing.T, pool *pgxpool.Pool, user pgtype.UUID, generation int64, want bool) {
	t.Helper()
	got, err := (access.Membership{Conn: pool}).Ended(ctx, family, user, generation)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("ended(%d) = %v, want %v", generation, got, want)
	}
}

func recordedRemoved(ctx context.Context, t *testing.T, pool *pgxpool.Pool, fam, user pgtype.UUID) bool {
	t.Helper()
	var removed bool
	if err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var err error
		removed, err = access.RecordedRemoved(ctx, tx, fam, user)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return removed
}

func memberShares(ctx context.Context, t *testing.T, pool *pgxpool.Pool, user pgtype.UUID) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM shares WHERE family_id = $1 AND member_user_id = $2`,
		family, user).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func insertNote(ctx context.Context, t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO notes (title, status, priority, version, created_at, updated_at,
		family_id, owner_user_id) VALUES ('n', 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2) RETURNING id`,
		family, owner).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func insertNoteTx(ctx context.Context, t *testing.T, tx pgx.Tx) int64 {
	t.Helper()
	var id int64
	if err := tx.QueryRow(ctx, `INSERT INTO notes (title, status, priority, version, created_at, updated_at,
		family_id, owner_user_id) VALUES ('n', 'ACTIVE', 'NORMAL', 0, now(), now(), $1, $2) RETURNING id`,
		family, owner).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func insertNotebook(ctx context.Context, t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(ctx, `INSERT INTO groups (title, color, version, created_at, updated_at, family_id,
		owner_user_id) VALUES ('book', 'blue', 0, now(), now(), $1, $2) RETURNING id`, family, owner).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func share(ctx context.Context, t *testing.T, pool *pgxpool.Pool, note, notebook *int64, to pgtype.UUID, at time.Time) {
	t.Helper()
	subject := 2
	if to.Valid {
		subject = 1
	}
	if _, err := pool.Exec(ctx, `INSERT INTO shares (family_id, note_id, notebook_id, subject, member_user_id, permission,
		granted_by_user_id, version, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, 1, $6, 0, $7, $7)`,
		family, note, notebook, subject, to, owner, at); err != nil {
		t.Fatal(err)
	}
}

func setup(t *testing.T) (context.Context, *pgxpool.Pool, *Projection) {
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
	name := "notes_members_" + hex.EncodeToString(suffix[:])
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
	return ctx, pool, NewProjection(pool, nil)
}
