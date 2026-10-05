package parser

import (
	"regexp"
	"strings"
)

const PrivatBankPackageID = "ua.privatbank.ap24"

type PrivatBankParser struct{}

func (PrivatBankParser) ID() string { return "privatbank" }

func (PrivatBankParser) Parse(text string) (*ParsedNotification, error) {
	if !isPrivatBankNotification(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, nil
	}

	return &ParsedNotification{
		Amount:   amount,
		Merchant: extractPrivatBankMerchant(text),
		CardHint: extractPrivatBankCardHint(text),
		Balance:  extractPrivatBankBalance(text),
		ParserID: "privatbank",
		RawText:  text,
	}, nil
}

func isPrivatBankNotification(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"privat24", "privatbank", "приват24", "приватбанк", "приват банк"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}

var privatBankCardMaskRegex = regexp.MustCompile(`(?i)(?:\d{4}\s*\*{2,}\s*(\d{4})|\*{1,}\s*(\d{4}))`)

func extractPrivatBankCardHint(text string) string {
	matches := privatBankCardMaskRegex.FindStringSubmatch(text)
	if len(matches) != 3 {
		return ""
	}
	if matches[1] != "" {
		return matches[1]
	}
	return matches[2]
}

var privatBankBalanceRegex = regexp.MustCompile(`(?i)(?:бал(?:анс)?\.?|balance|available|залишок|остаток)\s*:?\s*((?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł)\s*[\d\s\x{00A0}\x{2009}\x{202F},.]+|[\d\s\x{00A0}\x{2009}\x{202F},.]+\s*(?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł))`)

func extractPrivatBankBalance(text string) *Money {
	matches := privatBankBalanceRegex.FindStringSubmatch(text)
	if len(matches) != 2 {
		return nil
	}
	amount, err := ParseAmount(matches[1])
	if err != nil || amount == nil {
		return nil
	}
	return &amount.Money
}

var privatBankMerchantRegexes = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:магазин|торговець|merchant|store)\s*[:#]?\s*([\p{L}0-9][\p{L}0-9 .&'"-]*?)(?:\s+(?:карт\w*|card|бал(?:анс)?\.?|balance|available|сума|amount|UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł|\*{1,}|\d{4}\*{2,})|[.,]|$)`),
	regexp.MustCompile(`(?i)(?:оплата|покупка|payment|purchase)\s+(?:в|у|at|from|за)?\s*([\p{L}][\p{L}0-9 .&'"-]*?)(?:\s+(?:карт\w*|card|бал(?:анс)?\.?|balance|available|сума|amount|UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł|\*{1,}|\d{4}\*{2,})|[.,]|$)`),
	regexp.MustCompile(`(?i)(?:переказ|transfer)\s+(?:на|to)\s+([\p{L}][\p{L}0-9 .&'"-]*?)(?:\s+(?:карт\w*|card|бал(?:анс)?\.?|balance|available|сума|amount|UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł|\*{1,}|\d{4}\*{2,})|[.,]|$)`),
	regexp.MustCompile(`(?i)(?:зараховано|зарахування|credited|credit)\s+(?:від|from)\s+([\p{L}][\p{L}0-9 .&'"-]*?)(?:\s+(?:карт\w*|card|бал(?:анс)?\.?|balance|available|сума|amount|UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł|\*{1,}|\d{4}\*{2,})|[.,]|$)`),
}

func extractPrivatBankMerchant(text string) string {
	for _, pattern := range privatBankMerchantRegexes {
		matches := pattern.FindStringSubmatch(text)
		if len(matches) == 2 {
			return strings.TrimSpace(strings.Trim(matches[1], " .,;:"))
		}
	}
	return ""
}
