package i18n

import (
	"fmt"
	"strings"
)

type Locale string

const (
	UK      Locale = "uk"
	EN      Locale = "en"
	Default        = UK
)

type Key string

var catalog = map[Locale]map[Key]string{UK: uk, EN: en}

func match(tag string) (Locale, bool) {
	subtag, _, _ := strings.Cut(strings.ToLower(strings.TrimSpace(tag)), "-")
	subtag, _, _ = strings.Cut(subtag, "_")
	subtag, _, _ = strings.Cut(subtag, ".")
	subtag, _, _ = strings.Cut(subtag, "@")
	_, ok := catalog[Locale(subtag)]
	return Locale(subtag), ok
}

func Resolve(flag, account, lang string) Locale {
	if flag != "" {
		if locale, ok := match(flag); ok {
			return locale
		}
		return Default
	}
	for _, tag := range []string{account, lang} {
		if locale, ok := match(tag); ok {
			return locale
		}
	}
	return Default
}

type Printer struct{ locale Locale }

func For(locale Locale) Printer {
	if _, ok := catalog[locale]; !ok {
		locale = Default
	}
	return Printer{locale: locale}
}

func (p Printer) Locale() Locale { return For(p.locale).locale }

func (p Printer) T(key Key, args ...any) string {
	format, ok := catalog[p.Locale()][key]
	if !ok {
		return string(key)
	}
	if len(args) == 0 {
		return format
	}
	return fmt.Sprintf(format, args...)
}
