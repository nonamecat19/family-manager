package crypto

import (
	"bytes"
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
	owner := Owner("capture", "fam", "user", "row1", "title")
	sealed, err := b.Seal("secret title", owner)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte("secret title")) {
		t.Fatal("plaintext visible in ciphertext")
	}
	got, err := b.Open(sealed, owner)
	if err != nil || got != "secret title" {
		t.Fatalf("Open = %q, %v", got, err)
	}
}

func TestSealIsRandomised(t *testing.T) {
	b := box(t)
	a, _ := b.Seal("same", Owner("capture", "f", "u", "r", "f"))
	c, _ := b.Seal("same", Owner("capture", "f", "u", "r", "f"))
	if bytes.Equal(a, c) {
		t.Fatal("two seals of the same plaintext must differ")
	}
}

func TestCiphertextBoundToFamily(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "famA", "user", "row", "field"))
	if _, err := b.Open(sealed, Owner("capture", "famB", "user", "row", "field")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another family must not open it: %v", err)
	}
}

func TestCiphertextBoundToUser(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "fam", "userA", "row", "field"))
	if _, err := b.Open(sealed, Owner("capture", "fam", "userB", "row", "field")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another user must not open it: %v", err)
	}
}

func TestCiphertextBoundToRow(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "fam", "user", "rowA", "field"))
	if _, err := b.Open(sealed, Owner("capture", "fam", "user", "rowB", "field")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another row must not open it: %v", err)
	}
}

func TestCiphertextBoundToField(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "fam", "user", "row", "title"))
	if _, err := b.Open(sealed, Owner("capture", "fam", "user", "row", "text")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another field must not open it: %v", err)
	}
}

func TestCiphertextBoundToDomain(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "fam", "user", "row", "field"))
	if _, err := b.Open(sealed, Owner("other", "fam", "user", "row", "field")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("another domain must not open it: %v", err)
	}
}

func TestTamperedOrShortCiphertext(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "f", "u", "r", "f"))
	sealed[len(sealed)-1] ^= 1
	if _, err := b.Open(sealed, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("tampered: %v", err)
	}
	if _, err := b.Open([]byte{1, 2}, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("short: %v", err)
	}
}

func TestWrongKeyCannotOpen(t *testing.T) {
	sealed, _ := box(t).Seal("token", Owner("capture", "f", "u", "r", "f"))
	other, _ := NewBox("ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=")
	if _, err := other.Open(sealed, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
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
	sealed, _ := b.Seal("token", Owner("capture", "f", "u", "r", "f"))
	if sealed[0] != version1 {
		t.Fatalf("first byte = %d, want version %d", sealed[0], version1)
	}
	sealed[0] = 9
	if _, err := b.Open(sealed, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("unknown version must not open: %v", err)
	}
}

func TestOwnerEncodingUnambiguous(t *testing.T) {
	if bytes.Equal(Owner("a:b", "c", "d", "e", "f"), Owner("a", "b:c", "d", "e", "f")) {
		t.Fatal("owner encoding must be unambiguous (family boundary)")
	}
	if bytes.Equal(Owner("a", "b", "c:d", "e", "f"), Owner("a", "b", "c", "d:e", "f")) {
		t.Fatal("owner encoding must be unambiguous (row/field boundary)")
	}
}

func TestEmptyPlaintextAndMinimalBlobs(t *testing.T) {
	b := box(t)
	sealed, err := b.Seal("", Owner("capture", "f", "u", "r", "f"))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := b.Open(sealed, Owner("capture", "f", "u", "r", "f")); err != nil || got != "" {
		t.Fatalf("empty round trip: %q %v", got, err)
	}
	if _, err := b.Open(sealed[:13], Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("version+nonce without a tag: %v", err)
	}
}
