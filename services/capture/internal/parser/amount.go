package parser

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

var amountRegex = regexp.MustCompile(`(?i)(?P<sign>[+-]?)\s*(?:(?P<currency1>UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł)\s*(?P<amount1>[\d\s\x{00A0}\x{2009}\x{202F},.]+)|(?P<amount2>[\d\s\x{00A0}\x{2009}\x{202F},.]+?)\s*(?P<currency2>UAH|грн(?:ив(?:ня|ні|ень))?|USD|дол(?:ар(?:ів|а)?)?|EUR|євро|PLN|₴|\$|€|zł))`)

var currencySymbols = map[string]string{
	"₴": "UAH", "$": "USD", "€": "EUR", "zł": "PLN",
	"UAH": "UAH", "грн": "UAH", "гривня": "UAH", "гривні": "UAH", "гривень": "UAH",
	"usd": "USD", "uah": "UAH", "eur": "EUR", "pln": "PLN",
	"USD": "USD", "дол": "USD", "долар": "USD", "долара": "USD", "доларів": "USD",
	"EUR": "EUR", "євро": "EUR", "PLN": "PLN",
}

var negativeKeywords = []string{
	"списано", "списаны", "сплачено", "оплачено", "покупка", "payment", "purchase", "charge", "debited", "withdrawn", "spent", "відправлено", "переказ",
}

var positiveKeywords = []string{
	"зараховано", "зачислено", "поступление", "пополнение", "возврат", "credited", "deposited", "deposit", "refund", "top up", "received", "incoming", "from", "отримано", "переказ вхідний", "transfer in",
}

func ParseAmount(text string) (*ParsedAmount, error) {
	if IsLikelyOTP(text) || IsPromo(text) {
		return nil, nil
	}
	matches := amountRegex.FindStringSubmatch(text)
	if matches == nil {
		return nil, nil
	}

	values := make(map[string]string)
	for i, name := range amountRegex.SubexpNames() {
		if i > 0 && name != "" {
			values[name] = matches[i]
		}
	}
	currency, amount := values["currency1"], values["amount1"]
	if currency == "" {
		currency, amount = values["currency2"], values["amount2"]
	}
	currency = normalizeCurrency(currency)
	if currency == "" {
		return nil, nil
	}
	minor, ok := parseMinor(amount)
	if !ok {
		return nil, nil
	}
	return &ParsedAmount{Money: Money{AmountMinor: minor, Currency: currency}, Direction: detectDirection(text, values["sign"]), Confidence: 0.8}, nil
}

func normalizeCurrency(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	return currencySymbols[value]
}

func normalizeAmount(value string) string {
	minor, ok := parseMinor(value)
	if !ok {
		return ""
	}
	return strconv.FormatInt(minor, 10)
}

func parseMinor(value string) (int64, bool) {
	value = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || r == '\u2009' || r == '\u202F' {
			return -1
		}
		return r
	}, strings.TrimSpace(value))
	value = strings.Trim(value, ".,;:!?\u00A0\u2009\u202F")
	if value == "" {
		return 0, false
	}

	lastComma, lastDot := strings.LastIndexByte(value, ','), strings.LastIndexByte(value, '.')
	decimalIndex := -1
	if lastComma >= 0 && lastDot >= 0 {
		decimalIndex = lastComma
		if lastDot > lastComma {
			decimalIndex = lastDot
		}
		if len(value)-decimalIndex-1 > 2 {
			decimalIndex = -1
		}
	} else if lastComma >= 0 || lastDot >= 0 {
		separator := lastComma
		if lastDot >= 0 {
			separator = lastDot
		}
		digitsAfter := len(value) - separator - 1
		if digitsAfter > 0 && digitsAfter <= 2 {
			decimalIndex = separator
		}
	}

	var whole, fraction strings.Builder
	for i, r := range value {
		if r >= '0' && r <= '9' {
			if decimalIndex >= 0 && i > decimalIndex {
				fraction.WriteRune(r)
			} else {
				whole.WriteRune(r)
			}
			continue
		}
		if (r == ',' || r == '.') && i != decimalIndex {
			continue
		}
		if r == ',' || r == '.' {
			continue
		}
		return 0, false
	}
	if whole.Len() == 0 {
		return 0, false
	}
	fractionValue := fraction.String()
	if len(fractionValue) > 2 {
		return 0, false
	}
	fractionValue += strings.Repeat("0", 2-len(fractionValue))
	wholeValue, err := strconv.ParseInt(whole.String(), 10, 64)
	if err != nil {
		return 0, false
	}
	fractionMinor := int64(0)
	if fractionValue != "" {
		fractionMinor, err = strconv.ParseInt(fractionValue, 10, 64)
		if err != nil {
			return 0, false
		}
	}
	if wholeValue > (int64(^uint64(0)>>1)-fractionMinor)/100 {
		return 0, false
	}
	return wholeValue*100 + fractionMinor, true
}

func detectDirection(text, sign string) Direction {
	if sign == "-" {
		return DirectionDebit
	}
	if sign == "+" {
		return DirectionCredit
	}
	lower := strings.ToLower(text)
	for _, keyword := range negativeKeywords {
		if strings.Contains(lower, keyword) {
			return DirectionDebit
		}
	}
	for _, keyword := range positiveKeywords {
		if strings.Contains(lower, keyword) {
			return DirectionCredit
		}
	}
	return DirectionDebit
}

func IsLikelyOTP(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"код", "code", "otp", "pin", "пароль", "password", "підтвердження", "confirm", "verify", "verification", "авторизація", "authorization", "authentication"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}

func IsPromo(text string) bool {
	lower := strings.ToLower(text)
	for _, keyword := range []string{"акция", "promo", "promotion", "sale", "discount", "знижка", "%", "процент", "percent", "cashback", "кэшбэк", "кешбек", "бонус", "bonus", "gift", "подарок", "безкоштовно", "free"} {
		if strings.Contains(lower, keyword) {
			return true
		}
	}
	return false
}
