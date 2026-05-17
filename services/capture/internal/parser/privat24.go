package parser

import (
	"regexp"
	"strconv"
	"strings"
)

type Privat24Parser struct{}

func (Privat24Parser) ID() string { return "privat24" }

func (Privat24Parser) Parse(text string) (*ParsedNotification, error) {
	if !isPrivat24Notification(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	merchant := extractPrivatMerchant(text)
	cardHint := extractCardHint(text)
	balance := extractPrivatBalance(text)

	return &ParsedNotification{
		Amount:       amount,
		Merchant:     merchant,
		CardHint:     cardHint,
		Balance:      balance,
		OccurredAt:   "",
		ParserID:     "privat24",
		RawText:      text,
	}, nil
}

func isPrivat24Notification(text string) bool {
	lower := strings.ToLower(text)
	privatKeywords := []string{
		"privat24", "приват24", "приват банк", "privatbank",
	}
	for _, kw := range privatKeywords {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	return false
}

var privatMerchantRegex = regexp.MustCompile(`(?i)(?:оплата|payment|покупка|purchase)\s+([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*))`)

func extractPrivatMerchant(text string) string {
	matches := privatMerchantRegex.FindStringSubmatch(text)
	if len(matches) > 1 {
		return strings.TrimSpace(matches[1])
	}
	return ""
}

var privatBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|остаток)[\s:]+([\d\s\x{00A0}\x{2009},.]+)\s*(?:UAH|USD|EUR|₴|\$|€)`)

func extractPrivatBalance(text string) *Money {
	matches := privatBalanceRegex.FindStringSubmatch(text)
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