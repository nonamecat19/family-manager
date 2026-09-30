package parser

import (
	"regexp"
	"strings"
)

type GenericParser struct{}

func (GenericParser) ID() string { return "generic" }

func (GenericParser) Parse(text string) (*ParsedNotification, error) {
	if datePattern.MatchString(text) && !hasTransactionLanguage(text) {
		return nil, nil
	}
	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, err
	}
	balance := extractGenericBalance(text)
	return &ParsedNotification{
		Amount:   amount,
		Merchant: extractGenericMerchant(text),
		CardHint: extractCardHint(text),
		Balance:  balance,
		ParserID: "generic",
		RawText:  text,
	}, nil
}

var genericMerchantRegexes = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:магазині|магазин|store|shop)\s+([\p{L}0-9\s.\-]+?)(?:\s+(?:карта|card|баланс|balance|залишок|remaining|\*|#|\.|,|$))`),
	regexp.MustCompile(`(?i)(?:в|at|from|у|від|in)\s+([\p{L}0-9\s.\-"']+?)(?:\s+(?:карта|card|баланс|balance|залишок|remaining|\*|#|\.|,|$))`),
	regexp.MustCompile(`(?i)(?:магазин|store|merchant|торговець|торговец)\s*[:#]?\s*([\p{L}0-9\s.\-"']+?)(?:\s+(?:карта|card|баланс|balance|залишок|remaining|\*|#|\.|,|$))`),
}

func extractGenericMerchant(text string) string {
	for _, re := range genericMerchantRegexes {
		matches := re.FindStringSubmatch(text)
		if len(matches) > 1 {
			return strings.TrimSpace(strings.Trim(matches[1], ".,;:"))
		}
	}
	return ""
}

var genericBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|balance|доступно|available|залишок|остаток|remaining)[\s:]+((?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł)\s*[\d\s\x{00A0}\x{2009}\x{202F},.]+|[\d\s\x{00A0}\x{2009}\x{202F},.]+\s*(?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł))`)

func extractGenericBalance(text string) *Money {
	matches := genericBalanceRegex.FindStringSubmatch(text)
	if len(matches) < 2 {
		return nil
	}
	amount, err := ParseAmount(matches[1])
	if err != nil || amount == nil {
		return nil
	}
	return &amount.Money
}

func detectCurrency(text string) string {
	match := amountRegex.FindStringSubmatch(text)
	if match == nil {
		return ""
	}
	for i, name := range amountRegex.SubexpNames() {
		if (name == "currency1" || name == "currency2") && match[i] != "" {
			return normalizeCurrency(match[i])
		}
	}
	return ""
}
