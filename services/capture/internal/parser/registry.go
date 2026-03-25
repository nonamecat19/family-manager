package parser

import "strings"

const MonobankPackageID = "com.ftband.mono"

func Parse(packageID, title, text string) (Result, bool) {
	input := strings.TrimSpace(strings.Join(nonEmpty(title, text), "\n"))
	var candidate Parser
	switch packageID {
	case MonobankPackageID:
		candidate = MonobankParser{}
	case PrivatBankPackageID:
		candidate = PrivatBankParser{}
	case PUMBPackageID:
		candidate = PUMBParser{}
	case SenseSuperAppPackageID, LegacyAlfaUkrainePackageID:
		candidate = SenseParser{}
	}
	if candidate != nil {
		parsed, err := candidate.Parse(input)
		if err == nil && parsed != nil {
			if result, ok := resultFromParsed(parsed); ok {
				return result, true
			}
		}
	}
	return ParseGeneric(input)
}

func nonEmpty(values ...string) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			result = append(result, strings.TrimSpace(value))
		}
	}
	return result
}

func resultFromParsed(parsed *ParsedNotification) (Result, bool) {
	if parsed == nil {
		return Result{}, false
	}
	result := Result{
		Merchant: parsed.Merchant,
		CardHint: parsed.CardHint,
		Parser:   parsed.ParserID,
	}
	if parsed.Amount != nil {
		result.AmountMinor = parsed.Amount.Money.AmountMinor
		result.Currency = parsed.Amount.Money.Currency
		result.Direction = parsed.Amount.Direction
	}
	if parsed.Balance != nil {
		balance := parsed.Balance.AmountMinor
		result.BalanceMinor = &balance
		if result.Currency == "" {
			result.Currency = parsed.Balance.Currency
		}
	}
	if parsed.Amount == nil && parsed.Balance == nil {
		return Result{}, false
	}
	return result, true
}
