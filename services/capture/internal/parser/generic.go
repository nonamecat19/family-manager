package parser

import (
	"regexp"
	"strconv"
	"strings"
)

type GenericParser struct{}

func (GenericParser) ID() string { return "generic" }

func (GenericParser) Parse(text string) (*ParsedNotification, error) {
	if IsLikelyOTP(text) || IsPromo(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	merchant := extractGenericMerchant(text)
	cardHint := extractCardHint(text)
	balance := extractGenericBalance(text)

	return &ParsedNotification{
		Amount:       amount,
		Merchant:     merchant,
		CardHint:     cardHint,
		Balance:      balance,
		OccurredAt:   "",
		ParserID:     "generic",
		RawText:      text,
	}, nil
}

var genericMerchantRegexes = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:в|at|за|from|у|in)\s+([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*|\.|,|$))`),
	regexp.MustCompile(`(?i)(?:магазин|store|merchant|торговец)\s*[:#]?\s*([А-Яа-яA-Za-z0-9\s\.\-"']+?)(?:\s+(?:карта|card|баланс|balance|\*|\.|,|$))`),
}

func extractGenericMerchant(text string) string {
	for _, re := range genericMerchantRegexes {
		matches := re.FindStringSubmatch(text)
		if len(matches) > 1 {
			return strings.TrimSpace(matches[1])
		}
	}
	return ""
}

var genericBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|доступно|available|остаток|remaining)[\s:]+([\d\s\x{00A0}\x{2009},.]+)\s*(?:UAH|USD|EUR|PLN|₴|\$|€|zł)`)

func extractGenericBalance(text string) *Money {
	matches := genericBalanceRegex.FindStringSubmatch(text)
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

func ParseNotification(text string) (*ParsedNotification, error) {
	parsers := []Parser{
		MonobankParser{},
		Privat24Parser{},
		PUMBParser{},
		SenseAlfaParser{},
		GenericParser{},
	}

	for _, p := range parsers {
		result, err := p.Parse(text)
		if err != nil {
			continue
		}
		if result != nil {
			return result, nil
		}
	}

	return nil, nil
}