package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestSenseParserGoldenFixtures(t *testing.T) {
	paths, err := filepath.Glob("testdata/sense/*.txt")
	if err != nil {
		t.Fatal(err)
	}
	goldenPaths := make([]string, 0, 4)
	for _, path := range paths {
		name := filepath.Base(path)
		if strings.HasPrefix(name, "sense_") || strings.HasPrefix(name, "alfa_") {
			goldenPaths = append(goldenPaths, path)
		}
	}
	if len(goldenPaths) != 4 {
		t.Fatalf("want four synthetic golden fixtures, got %d", len(goldenPaths))
	}
	languages := map[string]int{"uk": 0, "en": 0}
	apps := map[string]int{"sense": 0, "alfa": 0}
	parser := SenseParser{}
	for _, inputPath := range goldenPaths {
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
			got, err := parser.Parse(string(input))
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, &want) {
				gotJSON, _ := json.MarshalIndent(got, "", "  ")
				wantJSON, _ := json.MarshalIndent(want, "", "  ")
				t.Errorf("parse result mismatch\ngot: %s\nwant: %s", gotJSON, wantJSON)
			}
			name := filepath.Base(inputPath)
			if strings.HasPrefix(name, "sense_") {
				apps["sense"]++
			} else if strings.HasPrefix(name, "alfa_") {
				apps["alfa"]++
			}
			if strings.Contains(name, "_uk_") {
				languages["uk"]++
			}
			if strings.Contains(name, "_en_") {
				languages["en"]++
			}
		})
	}
	if languages["uk"] != 2 || languages["en"] != 2 || apps["sense"] != 2 || apps["alfa"] != 2 {
		t.Fatalf("want uk/en fixtures for both apps, got languages=%+v apps=%+v", languages, apps)
	}
}

func TestSenseParserRejectsOtherSendersAndNonTransactions(t *testing.T) {
	parser := SenseParser{}
	for _, text := range []string{
		"Other Bank: Purchase at Market for 12.00 UAH",
		"Sense SuperApp: Verification code 123456 UAH",
		"Alfa-Bank Ukraine: Special offer 20% discount",
		"Sense SuperApp: Your statement is ready",
	} {
		got, err := parser.Parse(text)
		if err != nil {
			t.Errorf("Parse(%q): %v", text, err)
		}
		if got != nil {
			t.Errorf("Parse(%q) = %+v, want nil", text, got)
		}
	}
}

func TestSenseParserRejectsAdversarialOTPAndPromoMessages(t *testing.T) {
	cases := []struct {
		name       string
		kind       string
		amountLine string
		predicate  func(string) bool
	}{
		{
			name:       "otp_uk.txt",
			kind:       "OTP",
			amountLine: "Підтвердіть оплату покупки на 12,50 грн",
			predicate:  IsLikelyOTP,
		},
		{
			name:       "otp_en.txt",
			kind:       "OTP",
			amountLine: "Payment purchase for UAH 18.40",
			predicate:  IsLikelyOTP,
		},
		{
			name:       "promo_uk.txt",
			kind:       "promo",
			amountLine: "Оплата покупки на 75,00 грн",
			predicate:  IsPromo,
		},
		{
			name:       "promo_en.txt",
			kind:       "promo",
			amountLine: "Payment purchase for USD 14.25",
			predicate:  IsPromo,
		},
	}
	parser := SenseParser{}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			text, err := os.ReadFile(filepath.Join("testdata/sense", testCase.name))
			if err != nil {
				t.Fatal(err)
			}
			if !testCase.predicate(string(text)) {
				t.Fatalf("fixture does not match %s rejection predicate", testCase.kind)
			}
			amount, err := ParseAmount(testCase.amountLine)
			if err != nil || amount == nil {
				t.Fatalf("transaction line must be parseable before the %s guard: amount=%+v err=%v", testCase.kind, amount, err)
			}
			got, err := parser.Parse(string(text))
			if err != nil {
				t.Fatalf("Parse: %v", err)
			}
			if got != nil {
				t.Fatalf("Parse(%q) = %+v, want nil", text, got)
			}
		})
	}
}

func TestSenseParserExposesCandidatePackageIDs(t *testing.T) {
	if SenseSuperAppPackageID != "ua.alfabank.mobile.android" {
		t.Errorf("Sense package candidate = %q", SenseSuperAppPackageID)
	}
	if LegacyAlfaUkrainePackageID != "ru.alfabank.mobile.ua.android" {
		t.Errorf("legacy Alfa package candidate = %q", LegacyAlfaUkrainePackageID)
	}
}
