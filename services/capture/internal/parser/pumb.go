package parser

import (
	"regexp"
	"strings"
)

const PUMBPackageID = "ua.com.pumb.mobile"

type PUMBParser struct{}

func (PUMBParser) ID() string { return "pumb" }

func (PUMBParser) Parse(text string) (*ParsedNotification, error) {
	if !isPUMBNotification(text) || isPUMBDeclined(text) {
		return nil, nil
	}

	amount, err := ParseAmount(text)
	if err != nil || amount == nil {
		return nil, err
	}

	return &ParsedNotification{
		Amount:   amount,
		Merchant: extractPUMBMerchant(text),
		CardHint: extractCardHint(text),
		Balance:  extractPUMBBalance(text),
		ParserID: "pumb",
		RawText:  text,
	}, nil
}

func isPUMBDeclined(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{
		"відхилено", "відхилена", "відмовлено", "відмова", "не виконано", "не вдалося",
		"declined", "rejected", "unsuccessful", "failed", "not completed", "could not be completed",
	} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}

func isPUMBNotification(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"pumb", "пумб", "перший український", "first ukrainian"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}

var pumbMerchantRegexes = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(?:за покупку в|покупка в|оплата в|в магазині|at|from|to)\s+([\p{L}0-9][\p{L}0-9 .\-"']*?)(?:\s+(?:карта|картка|card|баланс|залишок|balance|available|\*|#)|[.,;]|$)`),
	regexp.MustCompile(`(?i)(?:магазин|merchant|торговець)\s*[:#]?\s*([\p{L}0-9][\p{L}0-9 .\-"']*?)(?:\s+(?:карта|картка|card|баланс|залишок|balance)|[.,;]|$)`),
}

func extractPUMBMerchant(text string) string {
	for _, re := range pumbMerchantRegexes {
		if matches := re.FindStringSubmatch(text); len(matches) > 1 {
			return strings.TrimSpace(strings.Trim(matches[1], " .,:;"))
		}
	}
	return ""
}

var pumbBalanceRegex = regexp.MustCompile(`(?i)(?:баланс|залишок|доступно|balance|available|remaining)[\s:]+((?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł)\s*[\d\s\x{00A0}\x{2009}\x{202F},.]+|[\d\s\x{00A0}\x{2009}\x{202F},.]+\s*(?:UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł))`)

func extractPUMBBalance(text string) *Money {
	matches := pumbBalanceRegex.FindStringSubmatch(text)
	if len(matches) < 2 {
		return nil
	}
	amount, err := ParseAmount(matches[1])
	if err != nil || amount == nil {
		return nil
	}
	return &amount.Money
}
