package membership

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

const (
	family = "00000000-0000-4000-8000-000000000001"
	user   = "00000000-0000-4000-8000-000000000002"
)

func TestEnded(t *testing.T) {
	boom := errors.New("connection reset")
	cases := []struct {
		name       string
		row        Revision
		err        error
		generation int64
		ended      bool
		wantErr    error
	}{
		{"removed after the token", Revision{Revision: 5, Removed: true}, nil, 4, true, nil},
		{"removed at the token's generation", Revision{Revision: 5, Removed: true}, nil, 5, false, nil},
		{"removed before the token", Revision{Revision: 5, Removed: true}, nil, 6, false, nil},
		{"joined after the token", Revision{Revision: 5}, nil, 4, false, nil},
		{"no row", Revision{Revision: 9, Removed: true}, pgx.ErrNoRows, 0, false, nil},
		{"wrapped no row", Revision{}, errors.Join(errors.New("get member revision"), pgx.ErrNoRows), 0, false, nil},
		{"lookup error", Revision{Revision: 9, Removed: true}, boom, 0, false, boom},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var calls int
			var got [2]pgtype.UUID
			lookup := Lookup(func(_ context.Context, f, u pgtype.UUID) (Revision, error) {
				calls++
				got = [2]pgtype.UUID{f, u}
				return c.row, c.err
			})
			f, u := pgconv.MustUUID(family), pgconv.MustUUID(user)
			for _, ended := range []func() (bool, error){
				func() (bool, error) { return Ended(context.Background(), lookup, f, u, c.generation) },
				func() (bool, error) { return lookup.Ended(context.Background(), f, u, c.generation) },
			} {
				e, err := ended()
				if e != c.ended || !errors.Is(err, c.wantErr) || (c.wantErr == nil && err != nil) {
					t.Fatalf("Ended = %v, %v; want %v, %v", e, err, c.ended, c.wantErr)
				}
			}
			if calls != 2 || got[0] != f || got[1] != u {
				t.Fatalf("calls=%d family=%v user=%v", calls, got[0], got[1])
			}
		})
	}
}

type subscription struct {
	subject events.Subject
	durable string
	stopped bool
}

type fakeBus struct {
	subs   []*subscription
	failOn events.Subject
	h      events.Handler
}

func (b *fakeBus) Subscribe(_ context.Context, subject events.Subject, durable string, h events.Handler) (func(), error) {
	if subject == b.failOn {
		return nil, errors.New("no consumer")
	}
	s := &subscription{subject: subject, durable: durable}
	b.subs = append(b.subs, s)
	b.h = h
	return func() { s.stopped = true }, nil
}

func TestSubscribeUsesThePerServiceDurables(t *testing.T) {
	bus := &fakeBus{}
	p := New(Options{DurableJoined: "recipes-members-joined", DurableRemoved: "recipes-members-removed",
		Apply: func(context.Context, Change) error { return nil }})
	stop, err := p.Subscribe(context.Background(), bus)
	if err != nil {
		t.Fatal(err)
	}
	if len(bus.subs) != 2 ||
		bus.subs[0].subject != events.SubjectFamilyMemberJoined || bus.subs[0].durable != "recipes-members-joined" ||
		bus.subs[1].subject != events.SubjectFamilyMemberRemoved || bus.subs[1].durable != "recipes-members-removed" {
		t.Fatalf("subscriptions = %+v %+v", bus.subs[0], bus.subs[1])
	}
	stop()
	if !bus.subs[0].stopped || !bus.subs[1].stopped {
		t.Fatal("stop did not stop both consumers")
	}

	failing := &fakeBus{failOn: events.SubjectFamilyMemberRemoved}
	if _, err := p.Subscribe(context.Background(), failing); err == nil || !failing.subs[0].stopped {
		t.Fatalf("a failed removed subscription must stop the joined one: err=%v", err)
	}
	if _, err := p.Subscribe(context.Background(), &fakeBus{failOn: events.SubjectFamilyMemberJoined}); err == nil {
		t.Fatal("a failed joined subscription must fail")
	}
}

func marshal(t *testing.T, m proto.Message) []byte {
	t.Helper()
	b, err := proto.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func logger(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
}

func TestHandleSkipsAndAppliesLikeRecipes(t *testing.T) {
	joined := events.SubjectFamilyMemberJoined
	removed := events.SubjectFamilyMemberRemoved
	cases := []struct {
		name    string
		subject events.Subject
		payload []byte
		applied *Change
		log     string
	}{
		{"joined", joined, marshal(t, &familyv1.MemberJoinedEvent{FamilyId: family, UserId: user, Revision: 3, Role: familyv1.Role_ROLE_ADMIN}),
			&Change{Subject: joined, FamilyID: family, UserID: user, Revision: 3}, ""},
		{"removed", removed, marshal(t, &familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: 4}),
			&Change{Subject: removed, Removed: true, FamilyID: family, UserID: user, Revision: 4}, ""},
		{"other subject is ignored", events.SubjectFamilyMemberInvited, []byte{0xff}, nil, ""},
		{"bad payload", joined, []byte{0xff, 0xff}, nil,
			`level=ERROR msg="member event: bad payload" subject=family.member.joined error=`},
		{"family id", removed, marshal(t, &familyv1.MemberRemovedEvent{FamilyId: "fam", UserId: user, Revision: 4}), nil,
			`level=ERROR msg="member event: family id is not a uuid" subject=family.member.removed` + "\n"},
		{"user id", joined, marshal(t, &familyv1.MemberJoinedEvent{FamilyId: family, UserId: "u", Revision: 4}), nil,
			`level=ERROR msg="member event: user id is not a uuid" subject=family.member.joined` + "\n"},
		{"zero revision", joined, marshal(t, &familyv1.MemberJoinedEvent{FamilyId: family, UserId: user}), nil,
			`level=WARN msg="member event: revision is not positive, skipped" subject=family.member.joined revision=0` + "\n"},
		{"negative revision", removed, marshal(t, &familyv1.MemberRemovedEvent{FamilyId: family, UserId: user, Revision: -1}), nil,
			`level=WARN msg="member event: revision is not positive, skipped" subject=family.member.removed revision=-1` + "\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var buf bytes.Buffer
			var got []Change
			p := New(Options{Log: logger(&buf), Apply: func(_ context.Context, ch Change) error {
				got = append(got, ch)
				return nil
			}})
			if err := p.Handle(context.Background(), c.subject, c.payload); err != nil {
				t.Fatalf("Handle = %v, want an ack", err)
			}
			if c.applied == nil {
				if len(got) != 0 {
					t.Fatalf("applied %+v", got)
				}
			} else {
				if len(got) != 1 {
					t.Fatalf("applied %d changes", len(got))
				}
				ch := got[0]
				if ch.Subject != c.applied.Subject || ch.Removed != c.applied.Removed || ch.FamilyID != family || ch.UserID != user ||
					ch.Revision != c.applied.Revision || pgconv.UUIDString(ch.Family) != family || pgconv.UUIDString(ch.User) != user {
					t.Fatalf("change = %+v", ch)
				}
				if ev, ok := ch.Event.(*familyv1.MemberJoinedEvent); ok && ev.GetRole() != familyv1.Role_ROLE_ADMIN {
					t.Fatalf("joined event lost its role: %v", ev)
				}
			}
			if c.log == "" && buf.Len() != 0 || !strings.HasPrefix(buf.String(), c.log) {
				t.Fatalf("log = %q, want prefix %q", buf.String(), c.log)
			}
		})
	}
}

func TestApplyErrorNaksTheMessage(t *testing.T) {
	boom := errors.New("apply member revision: deadlock")
	p := New(Options{Apply: func(context.Context, Change) error { return boom }})
	payload := marshal(t, &familyv1.MemberJoinedEvent{FamilyId: family, UserId: user, Revision: 1})
	if err := p.Handle(context.Background(), events.SubjectFamilyMemberJoined, payload); !errors.Is(err, boom) {
		t.Fatalf("Handle = %v, want %v", err, boom)
	}
}

func TestCustomDecoderAndSkipHook(t *testing.T) {
	errRange := errors.New("instant out of range")
	var skips []string
	var applied []Change
	p := New(Options{
		Decode: func(_ context.Context, subject events.Subject, payload []byte) (Change, error) {
			switch string(payload) {
			case "range":
				return Change{}, errRange
			case "garbage":
				return Change{}, &Skip{Reason: SkipBadPayload, Subject: subject}
			}
			parts := strings.Split(string(payload), "|")
			return Validate(subject, parts[0], parts[1], 2, "notes event", pgconv.UUID)
		},
		OnSkip: func(_ context.Context, s *Skip) {
			if s.Reason == SkipBadFamilyID || s.Reason == SkipBadUserID {
				skips = append(skips, string(s.Subject)+": ids are not uuids")
				return
			}
			skips = append(skips, s.Error())
		},
		Apply: func(_ context.Context, c Change) error {
			applied = append(applied, c)
			return nil
		},
	})
	ctx := context.Background()
	if err := p.Handle(ctx, events.SubjectFamilyMemberRemoved, []byte("range")); !errors.Is(err, errRange) {
		t.Fatalf("a decoder error that is not a skip must nak: %v", err)
	}
	for _, payload := range []string{"garbage", "x|" + user, family + "|y", family + "|" + user} {
		if err := p.Handle(ctx, events.SubjectFamilyMemberJoined, []byte(payload)); err != nil {
			t.Fatalf("Handle(%q) = %v", payload, err)
		}
	}
	want := []string{"family.member.joined: bad payload: <nil>", "family.member.joined: ids are not uuids", "family.member.joined: ids are not uuids"}
	if !slices.Equal(skips, want) {
		t.Fatalf("skips = %q, want %q", skips, want)
	}
	if len(applied) != 1 || applied[0].Event != "notes event" || applied[0].Removed {
		t.Fatalf("applied = %+v", applied)
	}
}

func TestSkipMessages(t *testing.T) {
	cases := map[string]*Skip{
		"family.member.joined: bad payload: eof":             {Reason: SkipBadPayload, Subject: "family.member.joined", Err: errors.New("eof")},
		`family.member.joined: family id "f" is not a uuid`:  {Reason: SkipBadFamilyID, Subject: "family.member.joined", FamilyID: "f"},
		`family.member.removed: user id "u" is not a uuid`:   {Reason: SkipBadUserID, Subject: "family.member.removed", UserID: "u"},
		"family.member.removed: revision -2 is not positive": {Reason: SkipBadRevision, Subject: "family.member.removed", Revision: -2},
	}
	for want, s := range cases {
		if s.Error() != want {
			t.Fatalf("Error() = %q, want %q", s.Error(), want)
		}
	}
	inner := errors.New("inner")
	if !errors.Is(&Skip{Reason: SkipBadPayload, Err: inner}, inner) {
		t.Fatal("a skip must unwrap to its cause")
	}
}

func TestDecodeProtoRefusesOtherSubjects(t *testing.T) {
	_, err := DecodeProto(context.Background(), events.SubjectFamilyMemberInvited, nil)
	var skip *Skip
	if err == nil || errors.As(err, &skip) {
		t.Fatalf("DecodeProto = %v, want a plain error", err)
	}
}
