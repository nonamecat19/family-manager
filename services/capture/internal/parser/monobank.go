package parser

import (
	"regexp"
	"strconv"
	"strings"
)

type MonobankParser struct{}

func (MonobankParser) ID() string { return "monobank" }

func (MonobankParser) Parse(text string) (*ParsedNotification, error) {
	if !isMonobankNotification(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	merchant := extractMerchant(text)
	cardHint := extractCardHint(text)
	balance := extractBalance(text)

	return &ParsedNotification{
		Amount:       amount,
		Merchant:     merchant,
		CardHint:     cardHint,
		Balance:      balance,
		OccurredAt:   "",
		ParserID:     "monobank",
		RawText:      text,
	}, nil
}

func isMonobankNotification(text string) bool {
	lower := strings.ToLower(text)
	monobankKeywords := []string{
		"monobank", "мonobank", "моно банк", "mono банк",
		"push notification", "пуш уведомление",
	}
	for _, kw := range monobankKeywords {
		if strings.Contains(lower, kw) {
			return true
		}
	}
	return false
}

var monobankMerchantRegex = regexp.MustCompile(`(?i)(?:в|at|за|from)\s+([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*))`)

func extractMerchant(text string) string {
	matches := monobankMerchantRegex.FindStringSubmatch(text)
	if len(matches) > 1 {
		return strings.TrimSpace(matches[1])
	}
	return ""
}

var cardHintRegex = regexp.MustCompile(`(?i)[\*#]\s*(\d{4})`)

func extractCardHint(text string) string {
	matches := cardHintRegex.FindStringSubmatch(text)
	if len(matches) > 1 {
		return matches[1]
	}
	return ""
}

var balanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|доступно|available)[\s:]+([\d\s\x{00A0}\x{2009},.]+)\s*(?:UAH|USD|EUR|PLN|₴|\$|€|zł)`)

func extractBalance(text string) *Money {
	matches := balanceRegex.FindStringSubmatch(text)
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