package crypto

import (
	"bytes"
	"encoding/hex"
	"errors"
	"strings"
	"testing"
)

const key = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="

func box(t *testing.T) *Box {
	t.Helper()
	b, err := NewBox(key)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestRoundTrip(t *testing.T) {
	b := box(t)
	owner := Owner("fam", "user")
	sealed, err := b.Seal("1//refresh-token", owner)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte("refresh-token")) {
		t.Fatal("plaintext visible in ciphertext")
	}
	got, err := b.Open(sealed, owner)
	if err != nil || got != "1//refresh-token" {
		t.Fatalf("Open = %q, %v", got, err)
	}
}

func TestSealIsRandomised(t *testing.T) {
	b := box(t)
	a, _ := b.Seal("same", Owner("f", "u"))
	c, _ := b.Seal("same", Owner("f", "u"))
	if bytes.Equal(a, c) {
		t.Fatal("two seals of the same plaintext must differ")
	}
}

func TestCiphertextIsBoundToItsOwner(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("fam", "alice"))
	if _, err := b.Open(sealed, Owner("fam", "bob")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("a token copied to another user's row must not open: %v", err)
	}
}

func TestTamperedOrShortCiphertext(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("f", "u"))
	sealed[len(sealed)-1] ^= 1
	if _, err := b.Open(sealed, Owner("f", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("tampered: %v", err)
	}
	if _, err := b.Open([]byte{1, 2}, Owner("f", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("short: %v", err)
	}
}

func TestWrongKeyCannotOpen(t *testing.T) {
	sealed, _ := box(t).Seal("token", Owner("f", "u"))
	other, _ := NewBox("ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=")
	if _, err := other.Open(sealed, Owner("f", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("wrong key: %v", err)
	}
}

func TestKeyValidation(t *testing.T) {
	for _, k := range []string{"", "not base64!", "c2hvcnQ="} {
		if _, err := NewBox(k); err == nil {
			t.Errorf("NewBox(%q) accepted a bad key", k)
		}
	}
	_, err := NewBox("c2hvcnQ=")
	if err == nil || !strings.Contains(err.Error(), "32 bytes") {
		t.Fatalf("error should name the size: %v", err)
	}
}

func TestSealedBlobIsVersioned(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("f", "u"))
	if sealed[0] != version1 {
		t.Fatalf("first byte = %d, want version %d", sealed[0], version1)
	}
	sealed[0] = 9
	if _, err := b.Open(sealed, Owner("f", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("unknown version must not open: %v", err)
	}
}

func TestOwnerBindsFamilyAndIsUnambiguous(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("famA", "u"))
	if _, err := b.Open(sealed, Owner("famB", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another family must not open it: %v", err)
	}
	if bytes.Equal(Owner("a:b", "c"), Owner("a", "b:c")) {
		t.Fatal("owner encoding must be unambiguous")
	}
	if _, err := b.Open(sealed, nil); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("empty owner: %v", err)
	}
}

func TestEmptyPlaintextAndMinimalBlobs(t *testing.T) {
	b := box(t)
	sealed, err := b.Seal("", Owner("f", "u"))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := b.Open(sealed, Owner("f", "u")); err != nil || got != "" {
		t.Fatalf("empty round trip: %q %v", got, err)
	}
	if _, err := b.Open(sealed[:13], Owner("f", "u")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("version+nonce without a tag: %v", err)
	}
}

func TestPinGoldenCiphertextsOpen(t *testing.T) {
	cases := []struct {
		family    string
		user      string
		plaintext string
		sealed    string
	}{
		{"6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60", "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", "1//0gRefreshTokenForTheFixture-0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", "01a624dca1c2215175fef173abfeb09e85237ae2d332e1063e7f9080cae4654dac4e5885bc679592f51d1decfe1a09dcbf43c99bfdcebb037fe079eac49c6ec087c932c8bce9c5b67c1f2424a6a1ba875ac3fa0faf1b0ffdc348a2e49a7f6525"},
		{"fam", "user", "1//0gRefreshTokenForTheFixture-user", "0130254fd14814d692bb21a94d09040b0e7a980735749f20b2faf3f97bf8907ed4b1990dbf1cc75c786b0317e6e16f82b287fd9bb0a6076cadff7a2082031e29"},
	}
	b, err := NewBox("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		sealed, err := hex.DecodeString(c.sealed)
		if err != nil {
			t.Fatal(err)
		}
		owner := Owner(c.family, c.user)
		got, err := b.Open(sealed, owner)
		if err != nil || got != c.plaintext {
			t.Fatalf("%s/%s: Open = %q, %v; want %q", c.family, c.user, got, err, c.plaintext)
		}
		sealed[len(sealed)-1] ^= 1
		if _, err := b.Open(sealed, owner); !errors.Is(err, ErrCiphertext) || err.Error() != "crypto: malformed or foreign ciphertext" {
			t.Fatalf("tampered golden: %v", err)
		}
	}
}

func TestPinErrorText(t *testing.T) {
	if _, err := NewBox("not base64!"); err == nil || !strings.HasPrefix(err.Error(), "crypto: key must be base64: ") {
		t.Fatalf("bad base64: %v", err)
	}
	if _, err := NewBox("c2hvcnQ="); err == nil || err.Error() != "crypto: key must decode to 32 bytes, got 5" {
		t.Fatalf("short key: %v", err)
	}
	if _, err := box(t).Open([]byte{1, 2}, Owner("f", "u")); err == nil || err.Error() != "crypto: malformed or foreign ciphertext" {
		t.Fatalf("short: %v", err)
	}
}
