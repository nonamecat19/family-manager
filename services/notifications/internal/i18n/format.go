package i18n

import (
	"math"
	"strconv"
	"strings"
	"time"
)

const nbsp = " "

type conventions struct {
	months       [12]string
	group        string
	decimal      string
	symbols      map[string]string
	symbolBefore bool
}

var formats = map[Locale]conventions{
	EN: {
		months: [12]string{"January", "February", "March", "April", "May", "June",
			"July", "August", "September", "October", "November", "December"},
		group:        ",",
		decimal:      ".",
		symbols:      map[string]string{"EUR": "€", "GBP": "£", "USD": "US$", "JPY": "JP¥"},
		symbolBefore: true,
	},
	UK: {
		months: [12]string{"січня", "лютого", "березня", "квітня", "травня", "червня",
			"липня", "серпня", "вересня", "жовтня", "листопада", "грудня"},
		group:   nbsp,
		decimal: ",",
		symbols: map[string]string{"UAH": "₴", "JPY": "¥"},
	},
}

var minorUnits = map[string]int{
	"BHD": 3, "CLP": 0, "IQD": 3, "ISK": 0, "JOD": 3, "JPY": 0, "KRW": 0, "KWD": 3, "LYD": 3,
	"OMR": 3, "PYG": 0, "RWF": 0, "TND": 3, "UGX": 0, "VND": 0, "VUV": 0, "XAF": 0, "XOF": 0, "XPF": 0,
}

func (l Locale) conventions() conventions {
	if c, ok := formats[l]; ok {
		return c
	}
	return formats[Default]
}

func (l Locale) Money(amountMinor int64, currency string) string {
	c := l.conventions()
	code := strings.ToUpper(strings.TrimSpace(currency))
	digits, ok := minorUnits[code]
	if !ok {
		digits = 2
	}

	sign, magnitude := "", uint64(amountMinor)
	if amountMinor < 0 {
		sign, magnitude = "-", -magnitude
	}
	text := strconv.FormatUint(magnitude, 10)
	if len(text) <= digits {
		text = strings.Repeat("0", digits-len(text)+1) + text
	}
	number := c.grouped(text[:len(text)-digits])
	if digits > 0 {
		number += c.decimal + text[len(text)-digits:]
	}

	symbol, known := c.symbols[code]
	if !known {
		symbol = code
	}
	switch {
	case symbol == "":
		return sign + number
	case !c.symbolBefore:
		return sign + number + nbsp + symbol
	case known:
		return sign + symbol + number
	default:
		return sign + symbol + nbsp + number
	}
}

func (c conventions) grouped(whole string) string {
	var b strings.Builder
	for i, r := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteString(c.group)
		}
		b.WriteRune(r)
	}
	return b.String()
}

func (l Locale) Percent(ratio float64) string {
	return l.conventions().grouped(strconv.FormatFloat(math.Round(math.Abs(ratio)*100), 'f', 0, 64)) + "%"
}

func (l Locale) DateTime(at time.Time, zone *time.Location) string {
	local := at.In(zone)
	return l.T(DateAndTime, local.Day(), l.conventions().months[local.Month()-1], local.Format("15:04"))
}
