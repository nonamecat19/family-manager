package parser

import (
	"regexp"
	"strconv"
	"strings"
)

type PUMBParser struct{}

func (PUMBParser) ID() string { return "pumb" }

func (PUMBParser) Parse(text string) (*ParsedNotification, error) {
	if !isPUMBNotification(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	merchant := extractPUMBMerchant(text)
	cardHint := extractCardHint(text)
	balance := extractPUMBBalance(text)

	return &ParsedNotification{
		Amount:       amount,
		Merchant:     merchant,
		CardHint:     cardHint,
		Balance:      balance,
		OccurredAt:   "",
		ParserID:     "pumb",
		RawText:      text,
	}, nil
}

func isPUMBNotification(text string) bool {
	lower := strings.ToLower(text)
	pumbKeywords := []string{
		"pumb", "пумб", "перший український", "first ukrainian",
	}
	for _, kw := range pumbKeywords {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	return false
}

var pumbMerchantRegex = regexp.MustCompile(`(?i)(?:списано|списані|зараховано|оплата|payment)\s+(?:в|at|за|from)?\s*([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*))`)

func extractPUMBMerchant(text string) string {
	matches := pumbMerchantRegex.FindStringSubmatch(text)
	if len(matches) > 1 {
		return strings.TrimSpace(matches[1])
	}
	return ""
}

var pumbBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|доступно|available)[\s:]+([\d\s\x{00A0}\x{2009},.]+)\s*(?:UAH|USD|EUR|₴|\$|€)`)

func extractPUMBBalance(text string) *Money {
	matches := pumbBalanceRegex.FindStringSubmatch(text)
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