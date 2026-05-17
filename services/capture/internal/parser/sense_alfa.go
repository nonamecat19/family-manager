package parser

import (
	"regexp"
	"strconv"
	"strings"
)

type SenseAlfaParser struct{}

func (SenseAlfaParser) ID() string { return "sense_alfa" }

func (SenseAlfaParser) Parse(text string) (*ParsedNotification, error) {
	if !isSenseAlfaNotification(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	merchant := extractSenseAlfaMerchant(text)
	cardHint := extractCardHint(text)
	balance := extractSenseAlfaBalance(text)

	return &ParsedNotification{
		Amount:       amount,
		Merchant:     merchant,
		CardHint:     cardHint,
		Balance:      balance,
		OccurredAt:   "",
		ParserID:     "sense_alfa",
		RawText:      text,
	}, nil
}

func isSenseAlfaNotification(text string) bool {
	lower := strings.ToLower(text)
	keywords := []string{
		"sense", "сенс", "alfa", "альфа", "alfa-bank", "alfa bank",
	}
	for _, kw := range keywords {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	return false
}

var senseAlfaMerchantRegex = regexp.MustCompile(`(?i)(?:списано|списані|зараховано|оплата|payment|покупка)\s+(?:в|at|за|from)?\s*([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*))`)

func extractSenseAlfaMerchant(text string) string {
	matches := senseAlfaMerchantRegex.FindStringSubmatch(text)
	if len(matches) > 1 {
		return strings.TrimSpace(matches[1])
	}
	return ""
}

var senseAlfaBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|доступно|available|остаток)[\s:]+([\d\s\x{00A0}\x{2009},.]+)\s*(?:UAH|USD|EUR|₴|\$|€)`)

func extractSenseAlfaBalance(text string) *Money {
	matches := senseAlfaBalanceRegex.FindStringSubmatch(text)
	if len(matches) < 2 {
		return nil
	}
	amountStr := normalizeAmount(matches[1])
	if amountStr == "" {
		return nil
	}
	currency := detectCurrency(text)
	if currency == "" {
		return nil
	}
	amountMinor, err := strconv.ParseInt(amountStr, 10, 64)
	if err != nil {
		return nil
	}
	return &Money{AmountMinor: amountMinor, Currency: currency}
}