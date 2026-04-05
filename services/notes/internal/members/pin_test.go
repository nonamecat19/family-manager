package members

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"time"

	"google.golang.org/protobuf/encoding/protowire"

	"github.com/nnc/family-manager/libs/go/events"
)

func pinLogger(out *strings.Builder) *slog.Logger {
	return slog.New(slog.NewTextHandler(out, &slog.HandlerOptions{ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
		if a.Key == slog.TimeKey {
			return slog.Attr{}
		}
		return a
	}}))
}

func TestPinSkippedEventsAreLoggedAndAcked(t *testing.T) {
	var noUUID []byte
	noUUID = protowire.AppendTag(noUUID, 1, protowire.BytesType)
	noUUID = protowire.AppendString(noUUID, "family")
	noUUID = protowire.AppendTag(noUUID, 2, protowire.BytesType)
	noUUID = protowire.AppendString(noUUID, userText)
	noUUID = protowire.AppendTag(noUUID, 5, protowire.VarintType)
	noUUID = protowire.AppendVarint(noUUID, 9)

	var badUser []byte
	badUser = protowire.AppendTag(badUser, 1, protowire.BytesType)
	badUser = protowire.AppendString(badUser, familyText)
	badUser = protowire.AppendTag(badUser, 2, protowire.BytesType)
	badUser = protowire.AppendString(badUser, "user")
	badUser = protowire.AppendTag(badUser, 5, protowire.VarintType)
	badUser = protowire.AppendVarint(badUser, 9)

	cases := []struct {
		name    string
		subject events.Subject
		payload []byte
		want    string
	}{
		{"truncated", events.SubjectFamilyMemberRemoved, []byte{0x0a, 0x05, 'x'},
			`level=ERROR msg="family.member.removed: bad payload" error="members: bad payload: unexpected EOF"` + "\n"},
		{"family not a uuid", events.SubjectFamilyMemberJoined, noUUID,
			`level=ERROR msg="family.member.joined: ids are not uuids"` + "\n"},
		{"user not a uuid", events.SubjectFamilyMemberRemoved, badUser,
			`level=ERROR msg="family.member.removed: ids are not uuids"` + "\n"},
		{"revision zero", events.SubjectFamilyMemberRemoved, removedPayload(family, member, 0),
			`level=ERROR msg="family.member.removed: revision is not positive" revision=0` + "\n"},
		{"revision negative", events.SubjectFamilyMemberJoined, joinedPayload(family, member, -2),
			`level=ERROR msg="family.member.joined: revision is not positive" revision=-2` + "\n"},
		{"other subject", events.SubjectFamilyMemberInvited, []byte{0x0a, 0x05, 'x'}, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var out strings.Builder
			p := NewProjection(nil, pinLogger(&out))
			if err := p.Handle(context.Background(), c.subject, c.payload); err != nil {
				t.Fatalf("Handle = %v, want the event acked", err)
			}
			if out.String() != c.want {
				t.Fatalf("log = %q\nwant %q", out.String(), c.want)
			}
		})
	}
}

func TestPinAnInstantOutOfRangeIsReturnedUnlogged(t *testing.T) {
	var ts []byte
	ts = protowire.AppendTag(ts, 1, protowire.VarintType)
	ts = protowire.AppendVarint(ts, uint64(instantMaxSecond+1))
	var b []byte
	b = protowire.AppendTag(b, 4, protowire.BytesType)
	b = protowire.AppendBytes(b, ts)
	var out strings.Builder
	err := NewProjection(nil, pinLogger(&out)).Handle(context.Background(), events.SubjectFamilyMemberRemoved, b)
	if !errors.Is(err, errInstantRange) || err.Error() != "members: occurred_at is outside the Instant range" {
		t.Fatalf("Handle = %v", err)
	}
	if out.Len() != 0 {
		t.Fatalf("log = %q", out.String())
	}
}

type pinBus struct {
	mu      sync.Mutex
	calls   []string
	failOn  events.Subject
	handler map[events.Subject]events.Handler
}

func (b *pinBus) record(s string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.calls = append(b.calls, s)
}

func (b *pinBus) Subscribe(_ context.Context, subject events.Subject, durable string, h events.Handler) (func(), error) {
	b.record("subscribe " + string(subject) + " " + durable)
	if subject == b.failOn {
		return nil, errors.New("no stream")
	}
	b.mu.Lock()
	if b.handler == nil {
		b.handler = map[events.Subject]events.Handler{}
	}
	b.handler[subject] = h
	b.mu.Unlock()
	return func() { b.record("stop " + string(subject)) }, nil
}

func (b *pinBus) snapshot() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return append([]string(nil), b.calls...)
}

func pinWait(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("timed out")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestPinSubscribeOrderDurablesAndStopOrder(t *testing.T) {
	bus := &pinBus{}
	s := NewSubscriber(NewProjection(nil, nil), func(context.Context) (Bus, func(), error) {
		bus.record("connect")
		return bus, func() { bus.record("close") }, nil
	}, slog.New(slog.DiscardHandler))
	stop := s.Start(context.Background())
	pinWait(t, s.Subscribed)
	stop()
	want := []string{
		"connect",
		"subscribe family.member.joined notes-members-joined",
		"subscribe family.member.removed notes-members-removed",
		"stop family.member.joined",
		"stop family.member.removed",
		"close",
	}
	if got := bus.snapshot(); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("calls =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if s.Subscribed() {
		t.Fatal("still subscribed after stop")
	}
}

func TestPinARemovedSubscribeFailureStopsJoinedThenCloses(t *testing.T) {
	bus := &pinBus{failOn: events.SubjectFamilyMemberRemoved}
	s := NewSubscriber(NewProjection(nil, nil), func(context.Context) (Bus, func(), error) {
		bus.record("connect")
		return bus, func() { bus.record("close") }, nil
	}, slog.New(slog.DiscardHandler))
	stop := s.Start(context.Background())
	pinWait(t, func() bool { return len(bus.snapshot()) >= 5 })
	stop()
	got := bus.snapshot()[:5]
	want := []string{
		"connect",
		"subscribe family.member.joined notes-members-joined",
		"subscribe family.member.removed notes-members-removed",
		"stop family.member.joined",
		"close",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("calls =\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

func TestPinTheSubscribedHandlersSkipLikeHandle(t *testing.T) {
	bus := &pinBus{}
	var out strings.Builder
	var mu sync.Mutex
	s := NewSubscriber(NewProjection(nil, slog.New(slog.NewTextHandler(&lockedWriter{mu: &mu, b: &out}, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))), func(context.Context) (Bus, func(), error) {
		return bus, func() {}, nil
	}, slog.New(slog.DiscardHandler))
	stop := s.Start(context.Background())
	defer stop()
	pinWait(t, s.Subscribed)
	for _, subject := range []events.Subject{events.SubjectFamilyMemberJoined, events.SubjectFamilyMemberRemoved} {
		bus.mu.Lock()
		h := bus.handler[subject]
		bus.mu.Unlock()
		if err := h(context.Background(), subject, removedPayload(family, member, 0)); err != nil {
			t.Fatal(err)
		}
	}
	mu.Lock()
	got := out.String()
	mu.Unlock()
	want := `level=ERROR msg="family.member.joined: revision is not positive" revision=0` + "\n" +
		`level=ERROR msg="family.member.removed: revision is not positive" revision=0` + "\n"
	if got != want {
		t.Fatalf("log = %q", got)
	}
}

type lockedWriter struct {
	mu *sync.Mutex
	b  *strings.Builder
}

func (w *lockedWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.Write(p)
}
