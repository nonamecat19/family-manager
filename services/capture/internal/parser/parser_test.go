package parser

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestParseAmount_GoldenFiles(t *testing.T) {
	testCases := []struct {
		name     string
		filename string
		wantErr  bool
	}{
		{"uk_1", "uk_1", false},
		{"uk_2", "uk_2", false},
		{"uk_3", "uk_3", false},
		{"en_1", "en_1", false},
		{"en_2", "en_2", false},
		{"en_3", "en_3", false},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			inputPath := filepath.Join("testdata", tc.filename+".txt")
			goldenPath := filepath.Join("testdata", tc.filename+".json")

			input, err := os.ReadFile(inputPath)
			if err != nil {
				t.Fatalf("read input: %v", err)
			}

			goldenData, err := os.ReadFile(goldenPath)
			if err != nil {
				t.Fatalf("read golden: %v", err)
			}

			var want ParsedNotification
			if err := json.Unmarshal(goldenData, &want); err != nil {
				t.Fatalf("unmarshal golden: %v", err)
			}

			got, err := ParseAmount(string(input))
			if tc.wantErr {
				if err == nil {
					t.Fatal("expected error but got none")
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseAmount: %v", err)
			}
			if got == nil {
				t.Fatal("expected parsed amount, got nil")
			}

			if got.Money.AmountMinor != want.Amount.Money.AmountMinor {
				t.Errorf("AmountMinor: got %d, want %d", got.Money.AmountMinor, want.Amount.Money.AmountMinor)
			}
			if got.Money.Currency != want.Amount.Money.Currency {
				t.Errorf("Currency: got %s, want %s", got.Money.Currency, want.Amount.Money.Currency)
			}
			if got.Direction != want.Amount.Direction {
				t.Errorf("Direction: got %s, want %s", got.Direction, want.Amount.Direction)
			}
		})
	}
}

func TestParseAmount_NegativeCases(t *testing.T) {
	negativeCases := []struct {
		name     string
		filename string
	}{
		{"otp_1", "neg_otp_1"},
		{"otp_2", "neg_otp_2"},
		{"promo_1", "neg_promo_1"},
		{"promo_2", "neg_promo_2"},
	}

	for _, tc := range negativeCases {
		t.Run(tc.name, func(t *testing.T) {
			inputPath := filepath.Join("testdata", tc.filename+".txt")
			input, err := os.ReadFile(inputPath)
			if err != nil {
				t.Fatalf("read input: %v", err)
			}

			got, err := ParseAmount(string(input))
			if err != nil {
				t.Fatalf("ParseAmount: %v", err)
			}
			if got != nil {
				t.Errorf("expected nil for negative case %s, got %+v", tc.name, got)
			}
		})
	}
}

func TestIsLikelyOTP(t *testing.T) {
	tests := []struct {
		input    string
		expected bool
	}{
		{"Your OTP code is 123456", true},
		{"Verification code: 789012", true},
		{"Your PIN is 1234", true},
		{"Payment of $100 at Store", false},
		{"Deposit 5000 UAH", false},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := IsLikelyOTP(tt.input)
			if got != tt.expected {
				t.Errorf("IsLikelyOTP(%q) = %v, want %v", tt.input, got, tt.expected)
			}
		})
	}
}

func TestIsPromo(t *testing.T) {
	tests := []struct {
		input    string
		expected bool
	}{
		{"Get 20% off your next purchase", true},
		{"Cashback 5% on all purchases", true},
		{"Special promotion this week", true},
		{"Payment of $100 at Store", false},
		{"Deposit 5000 UAH", false},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := IsPromo(tt.input)
			if got != tt.expected {
				t.Errorf("IsPromo(%q) = %v, want %v", tt.input, got, tt.expected)
			}
		})
	}
}

func TestNormalizeAmount(t *testing.T) {
	tests := []struct {
		input    string
		expected string
	}{
		{"1 250,50", "125050"},
		{"1\u00A0250\u2009,50", "125050"},
		{"1,250.50", "125050"},
		{"2 500.00", "250000"},
		{"350,00", "35000"},
		{"150,00", "15000"},
		{"125.50", "12550"},
		{"0,01", "1"},
		{"100", "10000"},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := normalizeAmount(tt.input)
			if got != tt.expected {
				t.Errorf("normalizeAmount(%q) = %q, want %q", tt.input, got, tt.expected)
			}
		})
	}
}

func TestNormalizeCurrency(t *testing.T) {
	tests := []struct {
		input    string
		expected string
	}{
		{"UAH", "UAH"},
		{"usd", "USD"},
		{"Eur", "EUR"},
		{"pln", "PLN"},
		{"₴", "UAH"},
		{"$", "USD"},
		{"€", "EUR"},
		{"zł", "PLN"},
		{"GBP", ""},
		{"", ""},
	}

	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got := normalizeCurrency(tt.input)
			if got != tt.expected {
				t.Errorf("normalizeCurrency(%q) = %q, want %q", tt.input, got, tt.expected)
			}
		})
	}
}
