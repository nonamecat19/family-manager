package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrivatBankFixtures(t *testing.T) {
	paths, err := filepath.Glob("testdata/privatbank/*.txt")
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) != 8 {
		t.Fatalf("want eight fixtures, got %d", len(paths))
	}
	languages := map[string]int{"uk": 0, "en": 0}
	for _, inputPath := range paths {
		t.Run(filepath.Base(inputPath), func(t *testing.T) {
			input, err := os.ReadFile(inputPath)
			if err != nil {
				t.Fatal(err)
			}
			goldenPath := strings.TrimSuffix(inputPath, ".txt") + ".json"
			golden, err := os.ReadFile(goldenPath)
			if err != nil {
				t.Fatal(err)
			}
			var want ParsedNotification
			if err := json.Unmarshal(golden, &want); err != nil {
				t.Fatal(err)
			}
			got, err := (PrivatBankParser{}).Parse(string(input))
			if err != nil {
				t.Fatal(err)
			}
			if got == nil {
				t.Fatal("expected PrivatBank notification")
			}
			if got.Amount.Money != want.Amount.Money || got.Amount.Direction != want.Amount.Direction || got.Merchant != want.Merchant || got.CardHint != want.CardHint || got.ParserID != want.ParserID {
				t.Errorf("parsed notification = %+v, want %+v", got, want)
			}
			if !sameMoney(got.Balance, want.Balance) {
				t.Errorf("balance = %+v, want %+v", got.Balance, want.Balance)
			}
			name := filepath.Base(inputPath)
			if strings.HasPrefix(name, "uk_") {
				languages["uk"]++
			}
			if strings.HasPrefix(name, "en_") {
				languages["en"]++
			}
		})
	}
	if languages["uk"] != 4 || languages["en"] != 4 {
		t.Fatalf("want four fixtures per language, got %+v", languages)
	}
}

func TestPrivatBankParserIdentityAndRecognition(t *testing.T) {
	if got := (PrivatBankParser{}).ID(); got != "privatbank" {
		t.Fatalf("parser ID = %q, want privatbank", got)
	}
	if PrivatBankPackageID != "ua.privatbank.ap24" {
		t.Fatalf("package ID = %q", PrivatBankPackageID)
	}
	for _, text := range []string{"Оплата 100 грн", "Payment 1.00 UAH"} {
		got, err := (PrivatBankParser{}).Parse(text)
		if err != nil {
			t.Fatal(err)
		}
		if got != nil {
			t.Errorf("unbranded text unexpectedly parsed: %+v", got)
		}
	}
}

func sameMoney(left, right *Money) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}
