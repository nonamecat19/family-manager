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
	if sealed[0] != 1 {
		t.Fatalf("first byte = %d, want version 1", sealed[0])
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

func TestGoldenCiphertextsOpen(t *testing.T) {
	cases := []struct {
		key       string
		domain    string
		parts     [4]string
		plaintext string
		sealed    string
	}{
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture", [4]string{"backup-fixture-family", "backup-fixture-user", "backup-fixture-row", "text"}, "monobank: Покупка в Сільпо на 125,50 грн. Картка *1234.", "01b359b69d21c70ee987a436c53d61577d4a49cc4c84e803654429511fee99ab74197e6529f9faa3bf36315b1cce965bdcba4e2c0e3aa7d8d9fdadae01a9a8dd3fc159b263985b9841e438073846065a69f0088f3f9c1b058dc48c6fd4eee29fbbe6f7485d2e3650a44500bc22"},
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture", [4]string{"6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60", "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", "11111111-2222-4333-8444-555555555555", "title"}, "Сільпо", "015a585bfe70b94248f5856621c4399fc4db8eb06fb42cce00c8eec861c181f15631827c2aa007df41"},
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture", [4]string{"", "", "", ""}, "", "01084ca6b89582649ff4e2362590cb8ab9d74dbc980c6b163d8f60e5e6"},
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture-notification", [4]string{"backup-fixture-family", "backup-fixture-user", "backup-fixture-row", "text"}, "monobank: Покупка в Сільпо на 125,50 грн. Картка *1234.", "0185c041f2d430139aa552dfab0745df6acbf2420958b25cdb405987b5e042d824f8806710b337cca1f3f80a14fd2b977efdbd3ed2b3caaf42add777b23d0c66d890dd60cb2f63d3b1a214502c70aa6b8a8a392e0d540369902cac29282f638b8babedc815282c38fd1b3a01d2"},
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture-notification", [4]string{"6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60", "0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d", "11111111-2222-4333-8444-555555555555", "title"}, "Сільпо", "01490f042ace97f68f918b79b10ccf900eb0eb381bf5452d10c5fe509aef4787e8e3ed6b526fd6f6f7"},
		{"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=", "capture-notification", [4]string{"", "", "", ""}, "", "0198362e177e9d547a868676d179026ee87d97a35c64de622e47e67e44"},
	}
	for _, c := range cases {
		b, err := NewBox(c.key)
		if err != nil {
			t.Fatal(err)
		}
		sealed, err := hex.DecodeString(c.sealed)
		if err != nil {
			t.Fatal(err)
		}
		owner := Owner(c.domain, c.parts[0], c.parts[1], c.parts[2], c.parts[3])
		got, err := b.Open(sealed, owner)
		if err != nil || got != c.plaintext {
			t.Fatalf("%s %q: Open = %q, %v; want %q", c.domain, c.parts, got, err, c.plaintext)
		}
		sealed[len(sealed)-1] ^= 1
		if _, err := b.Open(sealed, owner); !errors.Is(err, ErrCiphertext) || err.Error() != "crypto: malformed or foreign ciphertext" {
			t.Fatalf("tampered golden: %v", err)
		}
	}
}
