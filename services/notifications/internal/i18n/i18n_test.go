package i18n

import (
	"regexp"
	"slices"
	"testing"
	"time"
)

func TestEveryKeyIsTranslatedWithTheSamePlaceholders(t *testing.T) {
	verbs := regexp.MustCompile(`%[a-z]`)
	if len(en) != len(uk) {
		t.Fatalf("en has %d keys, uk has %d", len(en), len(uk))
	}
	for key, english := range en {
		ukrainian, ok := uk[key]
		if !ok {
			t.Errorf("uk is missing %q", key)
			continue
		}
		if want, got := verbs.FindAllString(english, -1), verbs.FindAllString(ukrainian, -1); !slices.Equal(want, got) {
			t.Errorf("%q: placeholders %v in en, %v in uk", key, want, got)
		}
	}
}

func TestMatchUsesTheLanguageSubtagAndFallsBackToUkrainian(t *testing.T) {
	for tag, want := range map[string]Locale{
		"uk": UK, "uk-UA": UK, "en": EN, "en_GB": EN, "EN-us": EN, "fr": UK, "english": UK, "": UK,
	} {
		if got := Match(tag); got != want {
			t.Errorf("Match(%q) = %q, want %q", tag, got, want)
		}
	}
}

func TestMoneyFollowsTheLocaleAndKeepsTheCurrencyOfTheAmount(t *testing.T) {
	for _, tc := range []struct {
		locale   Locale
		minor    int64
		currency string
		want     string
	}{
		{UK, 123450, "UAH", "1 234,50 ₴"},
		{UK, -123456750, "USD", "-1 234 567,50 USD"},
		{UK, 5, "EUR", "0,05 EUR"},
		{EN, 123450, "UAH", "UAH 1,234.50"},
		{EN, -123456750, "USD", "-US$1,234,567.50"},
		{EN, 100000, "EUR", "€1,000.00"},
		{EN, 500, "JPY", "JP¥500"},
		{EN, 1500, "KWD", "KWD 1.500"},
		{EN, 100, "", "1.00"},
	} {
		if got := tc.locale.Money(tc.minor, tc.currency); got != tc.want {
			t.Errorf("%s Money(%d, %q) = %q, want %q", tc.locale, tc.minor, tc.currency, got, tc.want)
		}
	}
}

func TestDateTimeIsShownInTheRecipientsZone(t *testing.T) {
	kyiv, err := time.LoadLocation("Europe/Kyiv")
	if err != nil {
		t.Fatalf("LoadLocation: %v", err)
	}
	at := time.Date(2026, time.December, 6, 22, 5, 0, 0, time.UTC)

	if got, want := UK.DateTime(at, kyiv), "7 грудня о 00:05"; got != want {
		t.Errorf("uk = %q, want %q", got, want)
	}
	if got, want := EN.DateTime(at, time.UTC), "6 December at 22:05"; got != want {
		t.Errorf("en = %q, want %q", got, want)
	}
}

func TestPercentIsRounded(t *testing.T) {
	if got := EN.Percent(1.2345); got != "123%" {
		t.Errorf("Percent = %q", got)
	}
}
