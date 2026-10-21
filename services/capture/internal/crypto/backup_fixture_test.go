package crypto

import (
	"encoding/hex"
	"os"
	"strings"
	"testing"
)

const backupFixtureText = "monobank: Покупка в Сільпо на 125,50 грн. Картка *1234."

func backupFixtureOwner() []byte {
	return Owner("capture-notification", "backup-fixture-family", "backup-fixture-user", "backup-fixture-row", "text")
}

func TestBackupFixtureSeal(t *testing.T) {
	out := os.Getenv("BACKUP_TEST_SEALED_OUT")
	keyB64 := os.Getenv("BACKUP_TEST_SEAL_KEY")
	if out == "" || keyB64 == "" {
		t.Skip("driven by infra/test-backup-encryption.sh")
	}
	b, err := NewBox(keyB64)
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := b.Seal(backupFixtureText, backupFixtureOwner())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(out, []byte(hex.EncodeToString(sealed)), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestBackupFixtureOpen(t *testing.T) {
	in := os.Getenv("BACKUP_TEST_SEALED_IN")
	keyB64 := os.Getenv("BACKUP_TEST_SEAL_KEY")
	expect := os.Getenv("BACKUP_TEST_EXPECT")
	if in == "" || keyB64 == "" || expect == "" {
		t.Skip("driven by infra/test-backup-encryption.sh")
	}
	raw, err := os.ReadFile(in)
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := hex.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	b, err := NewBox(keyB64)
	if err != nil {
		t.Fatal(err)
	}
	got, err := b.Open(sealed, backupFixtureOwner())
	switch expect {
	case "open":
		if err != nil || got != backupFixtureText {
			t.Fatalf("fixture did not open with the held seal key: %v", err)
		}
	case "fail":
		if err == nil {
			t.Fatal("fixture opened with a key that is not its seal key")
		}
	default:
		t.Fatalf("unknown BACKUP_TEST_EXPECT %q", expect)
	}
}
