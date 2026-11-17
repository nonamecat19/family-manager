package notify

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/nnc/family-manager/libs/go/events"
)

func sendBurst(t *testing.T, f *fixture, event, key string, at time.Time) error {
	t.Helper()
	c, err := f.n.claim(context.Background(), events.SubjectNotesCommentAdded, event)
	if err != nil || c == nil {
		t.Fatalf("claim = %v, %v", c, err)
	}
	return f.n.send(context.Background(), events.SubjectNotesCommentAdded, &notice{
		topic:    "notes.comment.added",
		text:     func(reader) (string, string) { return "title", "body" },
		familyID: family,
		userIDs:  []string{alice},
		burst:    &burst{key: key, at: at},
	}, c)
}

func TestOneBurstSendsOnePush(t *testing.T) {
	f := newFixture()
	f.member(alice, family, "notes")
	at := time.Unix(1_800_000_000, 0)

	for i, step := range []struct {
		key  string
		at   time.Time
		sent int
	}{
		{"note-1", at, 1},
		{"note-1", at.Add(time.Minute), 1},
		{"note-2", at.Add(time.Minute), 2},
		{"note-1", at.Add(burstWindow), 3},
	} {
		if err := sendBurst(t, f, string(rune('a'+i)), step.key, step.at); err != nil {
			t.Fatalf("step %d: %v", i, err)
		}
		if got := len(f.sender.sent()); got != step.sent {
			t.Fatalf("step %d: %d pushes, want %d", i, got, step.sent)
		}
	}
}

func TestAFailedPushDoesNotSilenceTheRestOfTheBurst(t *testing.T) {
	f := newFixture()
	f.member(alice, family, "notes")
	at := time.Unix(1_800_000_000, 0)
	f.sender.fail = errors.New("expo is down")

	if err := sendBurst(t, f, "a", "note-1", at); err == nil {
		t.Fatal("send = nil error")
	}
	f.sender.fail = nil
	if err := sendBurst(t, f, "b", "note-1", at); err != nil {
		t.Fatalf("send: %v", err)
	}
	if got := len(f.sender.sent()); got != 1 {
		t.Fatalf("%d pushes, want 1", got)
	}
}
