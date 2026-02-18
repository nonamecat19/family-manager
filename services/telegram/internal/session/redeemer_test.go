package session

import (
	"context"
	"testing"
	"time"
)

func TestRedeemUsesOnlyThePrivateClient(t *testing.T) {
	f := newFixture(t)
	private := &fakeAuth{}
	store := NewStore(Options{
		Queries:  f.q,
		Box:      newTestBox(t),
		Auth:     f.auth,
		Redeemer: private,
		Now:      func() time.Time { return f.now },
	})

	if _, err := store.Redeem(context.Background(), "link-token", ada, 99); err != nil {
		t.Fatalf("Redeem: %v", err)
	}
	if len(private.redeemed) != 1 || len(f.auth.redeemed) != 0 {
		t.Errorf("private=%d public=%d redeems, want 1 and 0", len(private.redeemed), len(f.auth.redeemed))
	}
}
