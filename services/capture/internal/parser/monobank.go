package parser

import (
	"regexp"
	"strings"
)

const monobankParserID = "monobank"

type MonobankParser struct{}

func (MonobankParser) ID() string { return monobankParserID }

func (MonobankParser) Parse(text string) (*ParsedNotification, error) {
	if !isMonobankNotification(text) {
		return nil, nil
	}

	transactionText := text
	if balanceLineStart := monobankBalanceLineStart.FindStringIndex(text); balanceLineStart != nil {
		transactionText = text[:balanceLineStart[0]]
	}
	amount, err := ParseAmount(transactionText)
	if err != nil {
		return nil, err
	}
	if amount != nil {
		amount.Direction = monobankDirection(transactionText, amount.Direction)
	}

	parsed := &ParsedNotification{
		Amount:   amount,
		Merchant: extractMonobankMerchant(transactionText),
		CardHint: extractCardHint(text),
		Balance:  extractMonobankBalance(text),
		ParserID: monobankParserID,
		RawText:  text,
	}
	if parsed.Amount == nil && parsed.Balance == nil {
		return nil, nil
	}
	return parsed, nil
}

func isMonobankNotification(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"monobank", "мonobank", "моно банк", "mono банк", "mono card"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}

var monobankBalanceLineStart = regexp.MustCompile(`(?i)(?:баланс|balance|залишок|остаток|available|доступно)`)

var monobankMerchantPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:покупка|оплата|списання|payment|purchase|charge)(?:\s+(?:в|у|at|за))?\s+([\p{L}\d][\p{L}\d .,&'’\-]*?)(?:\s+(?:на|за|for|карта|картка|card|баланс|balance|залишок|available|[*#])|[,.;]|$)`),
	regexp.MustCompile(`(?i)(?:від|from)\s+([\p{L}][\p{L} .&'’\-]*?)(?:[:\d,.;]|$)`),
}

func extractMonobankMerchant(text string) string {
	for _, pattern := range monobankMerchantPatterns {
		matches := pattern.FindStringSubmatch(text)
		if len(matches) > 1 {
			return strings.TrimSpace(strings.Trim(matches[1], " .,:;"))
		}
	}
	return ""
}

var monobankCardHintPattern = regexp.MustCompile(`(?i)(?:\*{1,}|#{1,}|••+|xx+)\s*(\d{4})`)

var monobankCreditPattern = regexp.MustCompile(`(?i)(?:повернення|refund|reversal|поповнення|зарахування|вхідний переказ|incoming transfer|top\s*up|received|credited)`)
var monobankDebitTransferPattern = regexp.MustCompile(`(?i)(?:переказ вихідний|outgoing transfer|transfer sent)`)

func monobankDirection(text string, fallback Direction) Direction {
	if monobankCreditPattern.MatchString(text) {
		return DirectionCredit
	}
	if monobankDebitTransferPattern.MatchString(text) {
		return DirectionDebit
	}
	return fallback
}

func extractMonobankBalance(text string) *Money {
	match := monobankBalanceLineStart.FindStringIndex(text)
	if match == nil {
		return nil
	}
	line := text[match[0]:]
	if end := strings.IndexAny(line, "\r\n"); end >= 0 {
		line = line[:end]
	}
	amount, err := ParseAmount(line)
	if err != nil || amount == nil {
		return nil
	}
	return &amount.Money
}

func extractCardHint(text string) string {
	matches := monobankCardHintPattern.FindStringSubmatch(text)
	if len(matches) > 1 {
		return matches[1]
	}
	return ""
}
