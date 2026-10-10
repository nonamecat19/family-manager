package seal

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

const key = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="

func box(t *testing.T, opts ...Option) *Box {
	t.Helper()
	b, err := NewBox(key, opts...)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

type golden struct {
	Source    string   `json:"source"`
	Key       string   `json:"key"`
	Domain    string   `json:"domain"`
	Parts     []string `json:"parts"`
	Owner     string   `json:"owner_hex"`
	Plaintext string   `json:"plaintext"`
	Sealed    string   `json:"sealed_hex"`
}

func goldens(t *testing.T) []golden {
	t.Helper()
	raw, err := os.ReadFile("testdata/golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var out []golden
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	if len(out) == 0 {
		t.Fatal("no golden ciphertexts")
	}
	return out
}

func TestGoldenCiphertextsFromCaptureAndTasksOpen(t *testing.T) {
	sources := map[string]int{}
	for _, g := range goldens(t) {
		sources[g.Source]++
		owner := Owner(g.Domain, g.Parts...)
		if hex.EncodeToString(owner) != g.Owner {
			t.Fatalf("%s %s %q: owner %x, recorded %s", g.Source, g.Domain, g.Parts, owner, g.Owner)
		}
		sealed, err := hex.DecodeString(g.Sealed)
		if err != nil {
			t.Fatal(err)
		}
		for _, opts := range [][]Option{nil, {WithErrorPrefix("crypto")}} {
			b, err := NewBox(g.Key, opts...)
			if err != nil {
				t.Fatal(err)
			}
			got, err := b.Open(sealed, owner)
			if err != nil || got != g.Plaintext {
				t.Fatalf("%s %s %q: Open = %q, %v; want %q", g.Source, g.Domain, g.Parts, got, err, g.Plaintext)
			}
			tampered := bytes.Clone(sealed)
			tampered[len(tampered)-1] ^= 1
			if _, err := b.Open(tampered, owner); !errors.Is(err, ErrCiphertext) {
				t.Fatalf("tampered golden opened: %v", err)
			}
		}
	}
	if sources["services/capture/internal/crypto"] == 0 || sources["services/tasks/internal/crypto"] == 0 {
		t.Fatalf("goldens must cover capture and tasks: %v", sources)
	}
}

func TestOwnerMatchesTheServiceLayouts(t *testing.T) {
	captureOwner := func(domain, familyID, userID, rowID, field string) []byte {
		out := []byte(domain)
		for _, part := range []string{familyID, userID, rowID, field} {
			out = append(out, byte(len(part)>>24), byte(len(part)>>16), byte(len(part)>>8), byte(len(part)))
			out = append(out, part...)
		}
		return out
	}
	if got, want := Owner("capture", "fam", "user", "row", "title"), captureOwner("capture", "fam", "user", "row", "title"); !bytes.Equal(got, want) {
		t.Fatalf("capture owner = %x, want %x", got, want)
	}
	want := append([]byte("google-refresh-token"), 0, 0, 0, 3, 'f', 'a', 'm', 0, 0, 0, 1, 'u')
	if got := Owner("google-refresh-token", "fam", "u"); !bytes.Equal(got, want) {
		t.Fatalf("tasks owner = %x, want %x", got, want)
	}
	if got := Owner("d"); !bytes.Equal(got, []byte("d")) {
		t.Fatalf("owner without parts = %x", got)
	}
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

func TestCiphertextBoundToEveryOwnerPart(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "fam", "user", "row", "field"))
	for name, other := range map[string][]byte{
		"family": Owner("capture", "famB", "user", "row", "field"),
		"user":   Owner("capture", "fam", "userB", "row", "field"),
		"row":    Owner("capture", "fam", "user", "rowB", "field"),
		"field":  Owner("capture", "fam", "user", "row", "text"),
		"domain": Owner("other", "fam", "user", "row", "field"),
		"empty":  nil,
		"fewer":  Owner("capture", "fam", "user"),
	} {
		if _, err := b.Open(sealed, other); !errors.Is(err, ErrCiphertext) {
			t.Fatalf("another %s must not open it: %v", name, err)
		}
	}
}

func TestTamperedOrShortCiphertext(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "f", "u", "r", "f"))
	sealed[len(sealed)-1] ^= 1
	if _, err := b.Open(sealed, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
		t.Fatalf("tampered: %v", err)
	}
	for _, short := range [][]byte{nil, {}, {1}, {1, 2}, make([]byte, 12)} {
		if _, err := b.Open(short, Owner("capture", "f", "u", "r", "f")); !errors.Is(err, ErrCiphertext) {
			t.Fatalf("short %x: %v", short, err)
		}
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

func TestErrorPrefixKeepsTheServiceText(t *testing.T) {
	cases := []struct {
		key, want string
	}{
		{"c2hvcnQ=", "crypto: key must decode to 32 bytes, got 5"},
		{"", "crypto: key must decode to 32 bytes, got 0"},
	}
	for _, c := range cases {
		if _, err := NewBox(c.key, WithErrorPrefix("crypto")); err == nil || err.Error() != c.want {
			t.Fatalf("NewBox(%q) error = %v, want %q", c.key, err, c.want)
		}
	}
	if _, err := NewBox("not base64!", WithErrorPrefix("crypto")); err == nil ||
		!strings.HasPrefix(err.Error(), "crypto: key must be base64: ") {
		t.Fatalf("base64 error = %v", err)
	}
	if _, err := NewBox("c2hvcnQ="); err == nil || err.Error() != "seal: key must decode to 32 bytes, got 5" {
		t.Fatalf("default prefix error = %v", err)
	}

	b := box(t, WithErrorPrefix("crypto"))
	_, err := b.Open([]byte{1, 2}, nil)
	if err == nil || err.Error() != "crypto: malformed or foreign ciphertext" || !errors.Is(err, ErrCiphertext) {
		t.Fatalf("prefixed open error = %v", err)
	}
	_, err = box(t).Open([]byte{1, 2}, nil)
	if !errors.Is(err, ErrCiphertext) || err.Error() != "seal: malformed or foreign ciphertext" {
		t.Fatalf("default open error = %v", err)
	}
	if errors.Is(errors.New("crypto: malformed or foreign ciphertext"), ErrCiphertext) {
		t.Fatal("an unrelated error with the same text must not match")
	}
}

func TestSealedBlobIsVersioned(t *testing.T) {
	b := box(t)
	sealed, _ := b.Seal("token", Owner("capture", "f", "u", "r", "f"))
	if sealed[0] != version1 {
		t.Fatalf("first byte = %d, want version %d", sealed[0], version1)
	}
	if len(sealed) != 1+12+len("token")+16 {
		t.Fatalf("sealed length = %d, want version + nonce + body + tag", len(sealed))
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
	if bytes.Equal(Owner("a", "bc"), Owner("a", "b", "c")) {
		t.Fatal("owner encoding must be unambiguous (part count)")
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

func TestGenerateKey(t *testing.T) {
	a, err := GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	c, _ := GenerateKey()
	if a == c {
		t.Fatal("two generated keys are equal")
	}
	if _, err := NewBox(a); err != nil {
		t.Fatalf("generated key rejected: %v", err)
	}
}
