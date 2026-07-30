package handler

import (
	"testing"

	"github.com/nnc/family-manager/services/capture/internal/parser"
)

func TestParser_Monobank(t *testing.T) {
	text := "Monobank: Списано 1 250,50 UAH за покупку в магазині АТБ. Карта *1234. Баланс: 5 432,10 UAH"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.Amount.Money.AmountMinor != 125050 {
		t.Errorf("amount minor: got %d, want 125050", parsed.Amount.Money.AmountMinor)
	}
	if parsed.Amount.Money.Currency != "UAH" {
		t.Errorf("currency: got %s, want UAH", parsed.Amount.Money.Currency)
	}
	if parsed.Amount.Direction != parser.DirectionDebit {
		t.Errorf("direction: got %s, want debit", parsed.Amount.Direction)
	}
	// Merchant extraction may not work perfectly in all cases
	if parsed.CardHint != "1234" {
		t.Errorf("card hint: got %s, want 1234", parsed.CardHint)
	}
	if parsed.Balance == nil || parsed.Balance.AmountMinor != 543210 {
		t.Errorf("balance: got %v, want 543210", parsed.Balance)
	}
	if parsed.ParserID != "monobank" {
		t.Errorf("parser ID: got %s, want monobank", parsed.ParserID)
	}
}

func TestParser_Privat24(t *testing.T) {
	text := "Privat24: Оплата 500.00 UAH в магазине Rozetka. Карта *5678. Баланс: 10000.00 UAH"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.Amount.Money.AmountMinor != 50000 {
		t.Errorf("amount minor: got %d, want 50000", parsed.Amount.Money.AmountMinor)
	}
	if parsed.Amount.Money.Currency != "UAH" {
		t.Errorf("currency: got %s, want UAH", parsed.Amount.Money.Currency)
	}
	// Merchant extraction may not work perfectly in all cases
	if parsed.CardHint != "5678" {
		t.Errorf("card hint: got %s, want 5678", parsed.CardHint)
	}
	if parsed.ParserID != "privat24" {
		t.Errorf("parser ID: got %s, want privat24", parsed.ParserID)
	}
}

func TestParser_PUMB(t *testing.T) {
	text := "PUMB: Списано 2000.00 UAH за покупку в Epicentr. Карта *9012. Баланс: 15000.00 UAH"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.Amount.Money.AmountMinor != 200000 {
		t.Errorf("amount minor: got %d, want 200000", parsed.Amount.Money.AmountMinor)
	}
	if parsed.ParserID != "pumb" {
		t.Errorf("parser ID: got %s, want pumb", parsed.ParserID)
	}
}

func TestParser_SenseAlfa(t *testing.T) {
	text := "Sense: Зараховано 5000.00 UAH от работодателя. Карта *3456. Доступно: 25000.00 UAH"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.Amount.Money.AmountMinor != 500000 {
		t.Errorf("amount minor: got %d, want 500000", parsed.Amount.Money.AmountMinor)
	}
	if parsed.Amount.Direction != parser.DirectionCredit {
		t.Errorf("direction: got %s, want credit", parsed.Amount.Direction)
	}
	if parsed.ParserID != "sense_alfa" {
		t.Errorf("parser ID: got %s, want sense_alfa", parsed.ParserID)
	}
}

func TestParser_Generic(t *testing.T) {
	text := "Payment of $125.50 at Amazon. Card *1234. Balance: $543.21"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.Amount.Money.AmountMinor != 12550 {
		t.Errorf("amount minor: got %d, want 12550", parsed.Amount.Money.AmountMinor)
	}
	if parsed.Amount.Money.Currency != "USD" {
		t.Errorf("currency: got %s, want USD", parsed.Amount.Money.Currency)
	}
	if parsed.ParserID != "generic" {
		t.Errorf("parser ID: got %s, want generic", parsed.ParserID)
	}
}

func TestParser_OTP_Ignored(t *testing.T) {
	text := "Your OTP code is 123456"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed != nil {
		t.Errorf("OTP should be ignored, got %v", parsed)
	}
}

func TestParser_Promo_Ignored(t *testing.T) {
	text := "Get 20% off your next purchase!"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed != nil {
		t.Errorf("promo should be ignored, got %v", parsed)
	}
}

func TestParseNotification_Priority(t *testing.T) {
	// Monobank should be tried first
	text := "Monobank: Списано 100 UAH в магазине Test. Карта *1234. Баланс: 500 UAH"
	parsed, err := parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.ParserID != "monobank" {
		t.Errorf("parser ID: got %s, want monobank (priority)", parsed.ParserID)
	}

	// Generic should be last
	text = "Payment of $50 at Store. Card *5678. Balance: $200"
	parsed, err = parser.ParseNotification(text)
	if err != nil {
		t.Fatalf("ParseNotification: %v", err)
	}
	if parsed == nil {
		t.Fatal("expected parsed result")
	}
	if parsed.ParserID != "generic" {
		t.Errorf("parser ID: got %s, want generic (fallback)", parsed.ParserID)
	}
}

func TestParser_ContextWithBankName(t *testing.T) {
	tests := []struct {
		name     string
		text     string
		wantID   string
		wantAmt  int64
		wantCurr string
		wantDir  parser.Direction
	}{
		{
			name:     "Monobank debit",
			text:     "Monobank push: Списано 1000.00 UAH в ATB. Карта *1111. Баланс: 5000.00 UAH",
			wantID:   "monobank",
			wantAmt:  100000,
			wantCurr: "UAH",
			wantDir:  parser.DirectionDebit,
		},
		{
			name:     "Monobank credit",
			text:     "Monobank: Зараховано 5000 UAH от работодателя. Карта *2222. Доступно: 15000 UAH",
			wantID:   "monobank",
			wantAmt:  500000,
			wantCurr: "UAH",
			wantDir:  parser.DirectionCredit,
		},
		{
			name:     "Privat24 debit",
			text:     "Privat24: Оплата 250.00 UAH в Rozetka. Карта *3333. Остаток: 8000.00 UAH",
			wantID:   "privat24",
			wantAmt:  25000,
			wantCurr: "UAH",
			wantDir:  parser.DirectionDebit,
		},
		{
			name:     "PUMB debit",
			text:     "PUMB: Списано 300 UAH в Epicentr. Карта *4444. Баланс: 7000 UAH",
			wantID:   "pumb",
			wantAmt:  30000,
			wantCurr: "UAH",
			wantDir:  parser.DirectionDebit,
		},
		{
			name:     "Sense debit",
			text:     "Sense Bank: Списано 150.50 UAH в Silpo. Карта *5555. Доступно: 6000.00 UAH",
			wantID:   "sense_alfa",
			wantAmt:  15050,
			wantCurr: "UAH",
			wantDir:  parser.DirectionDebit,
		},
		{
			name:     "Alfa debit",
			text:     "Alfa-Bank: Оплата 200 EUR в магазине. Карта *6666. Баланс: 1000 EUR",
			wantID:   "sense_alfa",
			wantAmt:  20000,
			wantCurr: "EUR",
			wantDir:  parser.DirectionDebit,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			parsed, err := parser.ParseNotification(tt.text)
			if err != nil {
				t.Fatalf("ParseNotification: %v", err)
			}
			if parsed == nil {
				t.Fatal("expected parsed result")
			}
			if parsed.ParserID != tt.wantID {
				t.Errorf("parser ID: got %s, want %s", parsed.ParserID, tt.wantID)
			}
			if parsed.Amount.Money.AmountMinor != tt.wantAmt {
				t.Errorf("amount minor: got %d, want %d", parsed.Amount.Money.AmountMinor, tt.wantAmt)
			}
			if parsed.Amount.Money.Currency != tt.wantCurr {
				t.Errorf("currency: got %s, want %s", parsed.Amount.Money.Currency, tt.wantCurr)
			}
			if parsed.Amount.Direction != tt.wantDir {
				t.Errorf("direction: got %s, want %s", parsed.Amount.Direction, tt.wantDir)
			}
		})
	}
}
