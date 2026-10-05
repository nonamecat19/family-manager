package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestPUMBParser_GoldenFixtures(t *testing.T) {
	tests := []string{"uk_debit", "en_debit"}
	for _, name := range tests {
		t.Run(name, func(t *testing.T) {
			base := filepath.Join("testdata", "pumb", name)
			input, err := os.ReadFile(base + ".txt")
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			golden, err := os.ReadFile(base + ".json")
			if err != nil {
				t.Fatalf("read golden: %v", err)
			}

			var want ParsedNotification
			if err := json.Unmarshal(golden, &want); err != nil {
				t.Fatalf("decode golden: %v", err)
			}
			got, err := (PUMBParser{}).Parse(strings.TrimSpace(string(input)))
			if err != nil {
				t.Fatalf("Parse: %v", err)
			}
			if !reflect.DeepEqual(got, &want) {
				gotJSON, _ := json.MarshalIndent(got, "", "  ")
				t.Fatalf("parsed notification differs from golden\ngot: %s\nwant: %s", gotJSON, golden)
			}
		})
	}
}

func TestPUMBParser_RejectsUnrelatedAndNonTransactions(t *testing.T) {
	for _, name := range []string{"unrelated", "otp_uk", "promo_en"} {
		t.Run(name, func(t *testing.T) {
			input, err := os.ReadFile(filepath.Join("testdata", "pumb", name+".txt"))
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			got, err := (PUMBParser{}).Parse(strings.TrimSpace(string(input)))
			if err != nil {
				t.Fatalf("Parse: %v", err)
			}
			if got != nil {
				t.Fatalf("expected no parsed notification, got %+v", got)
			}
		})
	}
}

func TestPUMBParser_RejectsDeclinedTransactionsWithAmounts(t *testing.T) {
	for _, name := range []string{"uk_declined", "en_declined"} {
		t.Run(name, func(t *testing.T) {
			input, err := os.ReadFile(filepath.Join("testdata", "pumb", name+".txt"))
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			text := strings.TrimSpace(string(input))
			amount, err := ParseAmount(text)
			if err != nil {
				t.Fatalf("ParseAmount: %v", err)
			}
			if amount == nil {
				t.Fatal("fixture must include a parseable transaction amount")
			}
			got, err := (PUMBParser{}).Parse(text)
			if err != nil {
				t.Fatalf("Parse: %v", err)
			}
			if got != nil {
				t.Fatalf("declined transaction must not be suggested, got %+v", got)
			}
		})
	}
}

func TestPUMBParser_IDAndUnverifiedPackageID(t *testing.T) {
	if got := (PUMBParser{}).ID(); got != "pumb" {
		t.Fatalf("ID: got %q, want pumb", got)
	}
	if PUMBPackageID == "" {
		t.Fatal("PUMB package ID constant must be defined for human verification")
	}
}
