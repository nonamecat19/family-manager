package parser

import (
	"regexp"
	"strings"
)

type Result struct {
	AmountMinor  int64     `json:"amount_minor"`
	Currency     string    `json:"currency"`
	Direction    Direction `json:"direction"`
	Merchant     string    `json:"merchant"`
	CardHint     string    `json:"card_hint"`
	BalanceMinor *int64    `json:"balance_minor"`
	Parser       string    `json:"parser"`
}

var datePattern = regexp.MustCompile(`\b(?:[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{2,4}|[0-9]{4}[./-][0-9]{1,2}[./-][0-9]{1,2})\b`)

func ParseNotification(text string) (*ParsedNotification, error) {
	parsers := []Parser{
		MonobankParser{},
		Privat24Parser{},
		PUMBParser{},
		SenseAlfaParser{},
		GenericParser{},
	}
	for _, candidate := range parsers {
		result, err := candidate.Parse(text)
		if err == nil && result != nil {
			return result, nil
		}
	}
	return nil, nil
}

func ParseGeneric(text string) (Result, bool) {
	if datePattern.MatchString(text) && !hasTransactionLanguage(text) {
		return Result{}, false
	}
	parsed, err := (GenericParser{}).Parse(text)
	if err != nil || parsed == nil || parsed.Amount == nil {
		return Result{}, false
	}
	result := Result{
		AmountMinor: parsed.Amount.Money.AmountMinor,
		Currency:    parsed.Amount.Money.Currency,
		Direction:   parsed.Amount.Direction,
		Merchant:    parsed.Merchant,
		CardHint:    parsed.CardHint,
		Parser:      parsed.ParserID,
	}
	if parsed.Balance != nil {
		balance := parsed.Balance.AmountMinor
		result.BalanceMinor = &balance
	}
	return result, true
}

func hasTransactionLanguage(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"оплата", "списано", "покупка", "зараховано", "переказ", "payment", "charge", "purchase", "debit", "credit", "deposit", "transfer", "refund"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}
