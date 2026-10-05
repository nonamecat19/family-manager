package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestMonobankParserGoldenFixtures(t *testing.T) {
	paths, err := filepath.Glob("testdata/monobank/*.txt")
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) != 12 {
		t.Fatalf("want 12 synthetic fixtures, got %d", len(paths))
	}
	languages := map[string]int{"uk": 0, "en": 0}
	parser := MonobankParser{}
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
			if strings.HasPrefix(name, "uk_") {
				languages["uk"]++
			}
			if strings.HasPrefix(name, "en_") {
				languages["en"]++
			}
		})
	}
	if languages["uk"] != 6 || languages["en"] != 6 {
		t.Fatalf("want six fixtures per language, got %+v", languages)
	}
}

func TestMonobankParserRejectsOtherSendersAndUnparseableMessages(t *testing.T) {
	parser := MonobankParser{}
	for _, text := range []string{
		"Bank notification: Purchase at Market for 12.00 UAH",
		"monobank: Your verification code is 123456",
		"monobank: Special offer 20% discount",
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
