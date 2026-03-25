package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseDispatchesEveryFixtureDirectory(t *testing.T) {
	packageIDs := map[string]string{
		"generic":    "com.example.userbank",
		"monobank":   MonobankPackageID,
		"privatbank": PrivatBankPackageID,
		"pumb":       PUMBPackageID,
		"sense":      SenseSuperAppPackageID,
	}
	parserIDs := map[string]string{
		"generic":    "generic",
		"monobank":   monobankParserID,
		"privatbank": "privatbank",
		"pumb":       "pumb",
		"sense":      senseParserID,
	}
	files, err := filepath.Glob(filepath.Join("testdata", "*", "*.txt"))
	if err != nil {
		t.Fatal(err)
	}
	rootFiles, err := filepath.Glob(filepath.Join("testdata", "*.txt"))
	if err != nil {
		t.Fatal(err)
	}
	files = append(files, rootFiles...)
	if len(files) == 0 {
		t.Fatal("no fixtures found")
	}
	seen := map[string]bool{}
	for _, inputPath := range files {
		directory := filepath.Base(filepath.Dir(inputPath))
		packageID := "com.example.userbank"
		if configured, ok := packageIDs[directory]; ok {
			packageID = configured
			seen[directory] = true
		}
		wantParser := parserIDs[directory]
		if wantParser == "" {
			wantParser = "generic"
		}
		t.Run(directory+"/"+filepath.Base(inputPath), func(t *testing.T) {
			text, err := os.ReadFile(inputPath)
			if err != nil {
				t.Fatal(err)
			}
			goldenPath := strings.TrimSuffix(inputPath, ".txt") + ".json"
			golden, err := os.ReadFile(goldenPath)
			if err != nil {
				if !os.IsNotExist(err) {
					t.Fatal(err)
				}
				if result, parsed := Parse(packageID, "", string(text)); parsed && result.Parser != "generic" {
					t.Fatalf("Parse(%q) = %+v, want generic fallback", inputPath, result)
				}
				return
			}
			var wantResult Result
			if err := json.Unmarshal(golden, &wantResult); err != nil {
				t.Fatal(err)
			}
			if wantResult.Parser != "" {
				got, parsed := Parse(packageID, "", string(text))
				if !parsed {
					t.Fatal("Parse returned no result for golden fixture")
				}
				if got.Parser != wantParser {
					t.Errorf("parser = %q, want %q", got.Parser, wantParser)
				}
				if got.AmountMinor != wantResult.AmountMinor || got.Currency != wantResult.Currency || got.Direction != wantResult.Direction {
					t.Errorf("amount = %d %s %s, want %d %s %s", got.AmountMinor, got.Currency, got.Direction, wantResult.AmountMinor, wantResult.Currency, wantResult.Direction)
				}
				return
			}
			var wantParsed ParsedNotification
			if err := json.Unmarshal(golden, &wantParsed); err != nil {
				t.Fatal(err)
			}
			got, parsed := Parse(packageID, "", string(text))
			if wantParsed.Amount == nil {
				if wantParsed.Balance == nil {
					if parsed {
						t.Fatalf("Parse(%q) = %+v, want fixture rejection", inputPath, got)
					}
					return
				}
				if !parsed {
					t.Fatal("Parse returned no result for balance fixture")
				}
				if got.Parser != wantParser || got.Currency != wantParsed.Balance.Currency || got.BalanceMinor == nil || *got.BalanceMinor != wantParsed.Balance.AmountMinor {
					t.Errorf("result = %+v, want parser %q and balance %d %s", got, wantParser, wantParsed.Balance.AmountMinor, wantParsed.Balance.Currency)
				}
				return
			}
			if !parsed {
				t.Fatal("Parse returned no result for golden fixture")
			}
			if got.Parser != wantParser {
				t.Errorf("parser = %q, want %q", got.Parser, wantParser)
			}
			if got.AmountMinor != wantParsed.Amount.Money.AmountMinor || got.Currency != wantParsed.Amount.Money.Currency || got.Direction != wantParsed.Amount.Direction {
				t.Errorf("amount = %d %s %s, want %d %s %s", got.AmountMinor, got.Currency, got.Direction, wantParsed.Amount.Money.AmountMinor, wantParsed.Amount.Money.Currency, wantParsed.Amount.Direction)
			}
		})
	}
	for directory := range packageIDs {
		if !seen[directory] {
			t.Errorf("no fixtures found for %q", directory)
		}
	}
}

func TestParseFallsBackForUnknownAndUnsupportedPackages(t *testing.T) {
	for _, packageID := range []string{"com.abank.app", "ru.raiffeisen.mobile", "com.example.userbank"} {
		t.Run(packageID, func(t *testing.T) {
			got, ok := Parse(packageID, "Bank", "Payment at Market for 12.00 UAH")
			if !ok {
				t.Fatal("Parse returned no generic fallback")
			}
			if got.Parser != "generic" {
				t.Errorf("parser = %q, want generic", got.Parser)
			}
		})
	}
}

func TestParseFallsBackWhenKnownBankParserDeclines(t *testing.T) {
	got, ok := Parse(MonobankPackageID, "", "Payment at Market for 12.00 UAH")
	if !ok {
		t.Fatal("Parse returned no generic fallback")
	}
	if got.Parser != "generic" {
		t.Errorf("parser = %q, want generic", got.Parser)
	}
}

func TestParseUsesTitleWhenBodyOmitsBankName(t *testing.T) {
	got, ok := Parse(MonobankPackageID, "monobank", "Покупка в Сільпо на 125,50 грн")
	if !ok {
		t.Fatal("Parse returned no result")
	}
	if got.Parser != monobankParserID {
		t.Errorf("parser = %q, want %q", got.Parser, monobankParserID)
	}
}
