package parser

import (
	"regexp"
	"strings"
)

const (
	SenseSuperAppPackageID     = "ua.alfabank.mobile.android"
	LegacyAlfaUkrainePackageID = "ru.alfabank.mobile.ua.android"
	senseParserID              = "sense_alfa"
)

type SenseParser struct{}

func (SenseParser) ID() string { return senseParserID }

func (SenseParser) Parse(text string) (*ParsedNotification, error) {
	if !isSenseNotification(text) || IsLikelyOTP(text) || IsPromo(text) {
		return nil, nil
	}

	transactionText := senseTransactionText(text)
	if transactionText == "" {
		return nil, nil
	}
	amount, err := ParseAmount(transactionText)
	if err != nil || amount == nil {
		return nil, err
	}

	return &ParsedNotification{
		Amount:   amount,
		Merchant: extractSenseMerchant(text),
		CardHint: extractCardHint(text),
		Balance:  extractSenseBalance(text),
		ParserID: senseParserID,
		RawText:  text,
	}, nil
}

func isSenseNotification(text string) bool {
	lower := strings.ToLower(text)
	for _, marker := range []string{"sense superapp", "sense bank", "sense: ", "сенс банк", "альфа-банк україни", "альфа-банк украины", "alfa-bank ukraine", "alfa bank ukraine", "alfa-bank:", "alfa bank:"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

var senseBalanceLabel = regexp.MustCompile(`(?i)(?:баланс|доступно|залишок|остаток|balance|available|remaining)`)
var senseAmountLine = regexp.MustCompile(`(?i)(?:сума|amount|списано|списання|зараховано|оплата|покупка|переказ|payment|purchase|charge|credited|deposit|transfer|refund)`)

func senseTransactionText(text string) string {
	for _, line := range strings.FieldsFunc(text, func(r rune) bool { return r == '\n' || r == '\r' }) {
		if senseBalanceLabel.MatchString(line) || !senseAmountLine.MatchString(line) {
			continue
		}
		amount, err := ParseAmount(line)
		if err == nil && amount != nil {
			return line
		}
	}
	return ""
}

var senseMerchantPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:торговець|мерчант|merchant|магазин|merchant name)\s*[:\-]\s*([^\r\n]+)`),
	regexp.MustCompile(`(?i)(?:від|from)[ \t]+([\p{L}\d][\p{L}\d .&'’\-]*)`),
	regexp.MustCompile(`(?i)(?:покупка|оплата|списання|списано|зараховано|payment|purchase|charge|credited)\s+(?:в|у|at|за|від|from)?\s*([\p{L}\d][\p{L}\d .,&'’\-]*?)(?:\s+(?:на|за|for|сума|amount|картка|карта|card|баланс|balance|доступно|available|[*#])|[,.;]|$)`),
}

func extractSenseMerchant(text string) string {
	for _, pattern := range senseMerchantPatterns {
		matches := pattern.FindStringSubmatch(text)
		if len(matches) > 1 {
			return strings.TrimSpace(strings.Trim(matches[1], " .,:;"))
		}
	}
	return ""
}

func extractSenseBalance(text string) *Money {
	for _, line := range strings.FieldsFunc(text, func(r rune) bool { return r == '\n' || r == '\r' }) {
		if !senseBalanceLabel.MatchString(line) {
			continue
		}
		amount, err := ParseAmount(line)
		if err == nil && amount != nil {
			return &amount.Money
		}
	}
	return nil
}
