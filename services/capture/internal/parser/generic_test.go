package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseGenericFixtures(t *testing.T) {
	files, err := filepath.Glob("testdata/generic/*.txt")
	if err != nil {
		t.Fatal(err)
	}
	if len(files) < 6 {
		t.Fatalf("want at least six fixtures, got %d", len(files))
	}
	languages := map[string]int{"uk": 0, "en": 0}
	for _, inputPath := range files {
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
			var want Result
			if err := json.Unmarshal(golden, &want); err != nil {
				t.Fatal(err)
			}
			got, ok := ParseGeneric(string(input))
			if strings.HasPrefix(filepath.Base(inputPath), "neg_") {
				if ok {
					t.Errorf("unexpected suggestion: %+v", got)
				}
				return
			}
			if !ok {
				t.Fatal("expected generic result")
			}
			if got.AmountMinor != want.AmountMinor || got.Currency != want.Currency || got.Direction != want.Direction || got.Merchant != want.Merchant || got.CardHint != want.CardHint || got.Parser != want.Parser {
				t.Errorf("result = %+v, want %+v", got, want)
			}
			if !sameInt64(got.BalanceMinor, want.BalanceMinor) {
				t.Errorf("balance = %v, want %v", intPointerValue(got.BalanceMinor), intPointerValue(want.BalanceMinor))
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
	if languages["uk"] < 3 || languages["en"] < 3 {
		t.Fatalf("want at least three fixtures per language, got %+v", languages)
	}
}

func TestParseAmountCurrenciesAndSeparators(t *testing.T) {
	cases := []struct {
		text     string
		minor    int64
		currency string
	}{
		{"Оплата 1\u00a0250\u2009,50 грн", 125050, "UAH"},
		{"Payment $1,250.50", 125050, "USD"},
		{"Charge 350,00 zł", 35000, "PLN"},
		{"Deposit 75 євро", 7500, "EUR"},
		{"Payment -€12.34", 1234, "EUR"},
	}
	for _, test := range cases {
		t.Run(test.text, func(t *testing.T) {
			got, err := ParseAmount(test.text)
			if err != nil {
				t.Fatal(err)
			}
			if got == nil || got.Money.AmountMinor != test.minor || got.Money.Currency != test.currency {
				t.Fatalf("ParseAmount() = %+v, want %d %s", got, test.minor, test.currency)
			}
		})
	}
}

func sameInt64(left, right *int64) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func intPointerValue(value *int64) any {
	if value == nil {
		return nil
	}
	return *value
}
