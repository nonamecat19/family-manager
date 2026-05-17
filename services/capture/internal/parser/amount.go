package parser

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

var (
	amountRegex = regexp.MustCompile(`(?i)(?P<sign>[+-]?)\s*(?:(?P<currency1>UAH|USD|EUR|PLN|₴|\$|€|zł)\s*(?P<amount1>[\d\s\x{00A0}\x{2009},.]+)|(?P<amount2>[\d\s\x{00A0}\x{2009},.]+)\s*(?P<currency2>UAH|USD|EUR|PLN|₴|\$|€|zł))`)
	
	currencySymbols = map[string]string{
		"₴":  "UAH",
		"$":  "USD",
		"€":  "EUR",
		"zł": "PLN",
		"UAH": "UAH",
		"USD": "USD",
		"EUR": "EUR",
		"PLN": "PLN",
	}
	
	negativeKeywords = []string{
		"списано", "списаны", "сплачено", "оплачено", "покупка", "покупка",
		"payment", "purchase", "charge", "debited", "withdrawn", "spent",
		"відправлено", "переказ", "transfer out",
	}
	
	positiveKeywords = []string{
		"зараховано", "зачислено", "поступление", "пополнение", "возврат",
		"credited", "deposited", "deposit", "refund", "top up", "received", "incoming", "from",
		"отримано", "переказ вхідний", "transfer in",
	}
)

func ParseAmount(text string) (*ParsedAmount, error) {
	matches := amountRegex.FindStringSubmatch(text)
	if matches == nil {
		return nil, nil
	}
	
	result := make(map[string]string)
	for i, name := range amountRegex.SubexpNames() {
		if i != 0 && name != "" {
			result[name] = matches[i]
		}
	}
	
	var currency, amountStr string
	if result["currency1"] != "" {
		currency = result["currency1"]
		amountStr = result["amount1"]
	} else if result["currency2"] != "" {
		currency = result["currency2"]
		amountStr = result["amount2"]
	} else {
		return nil, nil
	}
	
	currency = normalizeCurrency(currency)
	if currency == "" {
		return nil, nil
	}
	
	amountStr = normalizeAmount(amountStr)
	if amountStr == "" {
		return nil, nil
	}
	
	amountMinor, err := strconv.ParseInt(amountStr, 10, 64)
	if err != nil {
		return nil, err
	}
	
	sign := result["sign"]
	direction := detectDirection(text, sign)
	
	return &ParsedAmount{
		Money: Money{
			AmountMinor: amountMinor,
			Currency:    currency,
		},
		Direction:  direction,
		Confidence: 0.8,
	}, nil
}

func normalizeCurrency(s string) string {
	s = strings.TrimSpace(strings.ToUpper(s))
	if code, ok := currencySymbols[s]; ok {
		return code
	}
	// Try case-insensitive lookup for symbols like zł
	for sym, code := range currencySymbols {
		if strings.EqualFold(s, sym) {
			return code
		}
	}
	return ""
}

func normalizeAmount(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '\u00A0' || r == '\u2009' || r == ' ' {
			return -1
		}
		return r
	}, s)
	
	// Detect format: if last comma/dot is followed by 2 digits and there are multiple separators, it's thousands
	lastComma := strings.LastIndex(s, ",")
	lastDot := strings.LastIndex(s, ".")
	
	var clean string
	if lastComma > lastDot {
		// Comma is decimal separator (European format)
		// Remove all dots (thousands), replace comma with dot
		clean = strings.ReplaceAll(s, ".", "")
		clean = strings.ReplaceAll(clean, ",", ".")
	} else if lastDot > lastComma {
		// Dot is decimal separator (US format)
		// Remove all commas (thousands)
		clean = strings.ReplaceAll(s, ",", "")
	} else {
		// Only one type of separator or none
		if strings.Contains(s, ",") && !strings.Contains(s, ".") {
			// Only comma - could be decimal (European) or thousands (US)
			// If comma followed by exactly 2 digits at end, treat as decimal
			if len(s) > 3 && s[len(s)-3] == ',' {
				clean = strings.ReplaceAll(s, ",", ".")
			} else {
				clean = strings.ReplaceAll(s, ",", "")
			}
		} else if strings.Contains(s, ".") && !strings.Contains(s, ",") {
			// Only dot - could be decimal (US) or thousands (European)
			if len(s) > 3 && s[len(s)-3] == '.' {
				clean = s // already correct
			} else {
				clean = strings.ReplaceAll(s, ".", "")
			}
		} else {
			clean = s // no separators
		}
	}
	
	// Parse as float and convert to minor units
	f, err := strconv.ParseFloat(clean, 64)
	if err != nil {
		return ""
	}
	
	// Round to 2 decimal places and convert to minor units
	minor := int64(f * 100 + 0.5) // +0.5 for rounding
	return strconv.FormatInt(minor, 10)
}

func detectDirection(text, sign string) Direction {
	lower := strings.ToLower(text)
	
	if sign == "-" {
		return DirectionDebit
	}
	if sign == "+" {
		return DirectionCredit
	}
	
	for _, kw := range negativeKeywords {
		if strings.Contains(lower, kw) {
			return DirectionDebit
		}
	}
	for _, kw := range positiveKeywords {
		if strings.Contains(lower, kw) {
			return DirectionCredit
		}
	}
	
	return DirectionDebit
}

func IsLikelyOTP(text string) bool {
	lower := strings.ToLower(text)
	otpPatterns := []string{
		"код", "code", "otp", "pin", "пароль", "password",
		"підтвердження", "confirm", "verify", "verification",
		"авторизація", "authorization", "authentication",
	}
	for _, p := range otpPatterns {
		if strings.Contains(lower, p) {
			return true
		}
	}
	return false
}

func IsPromo(text string) bool {
	lower := strings.ToLower(text)
	promoPatterns := []string{
		"акция", "promo", "promotion", "sale", "discount", "знижка",
		"%", "процент", "percent", "cashback", "кэшбэк", "кeshbek",
		"бонус", "bonus", "gift", "подарок", "безкоштовно", "free",
	}
	for _, p := range promoPatterns {
		if strings.Contains(lower, p) {
			return true
		}
	}
	return false
}

func HasDigits(s string) bool {
	for _, r := range s {
		if unicode.IsDigit(r) {
			return true
		}
	}
	return false
}

func detectCurrency(text string) string {
	lower := strings.ToLower(text)
	for sym, code := range currencySymbols {
		if strings.Contains(lower, strings.ToLower(sym)) {
			return code
		}
	}
	return ""
}