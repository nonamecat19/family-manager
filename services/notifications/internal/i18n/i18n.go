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

var Supported = []Locale{UK, EN}

type Key string

var catalog = map[Locale]map[Key]string{UK: uk, EN: en}

func Match(tag string) Locale {
	language, _, _ := strings.Cut(strings.ReplaceAll(strings.TrimSpace(tag), "_", "-"), "-")
	for _, locale := range Supported {
		if strings.EqualFold(language, string(locale)) {
			return locale
		}
	}
	return Default
}

func (l Locale) T(key Key, args ...any) string {
	dict, ok := catalog[l]
	if !ok {
		dict = catalog[Default]
	}
	format, ok := dict[key]
	if !ok {
		return string(key)
	}
	if len(args) == 0 {
		return format
	}
	return fmt.Sprintf(format, args...)
}
