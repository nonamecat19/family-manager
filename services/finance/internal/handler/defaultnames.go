package handler

import "strings"

const (
	localeUK = "uk"
	localeEN = "en"
)

type localized struct{ uk, en string }

func knownLocale(tag string) string {
	language, _, _ := strings.Cut(strings.ReplaceAll(strings.TrimSpace(tag), "_", "-"), "-")
	switch {
	case strings.EqualFold(language, localeEN):
		return localeEN
	case strings.EqualFold(language, localeUK):
		return localeUK
	}
	return ""
}

func resolveLocale(claim, requested string) string {
	if locale := knownLocale(requested); locale != "" {
		return locale
	}
	if locale := knownLocale(claim); locale != "" {
		return locale
	}
	return localeUK
}

func (n localized) in(locale string) string {
	if locale == localeEN {
		return n.en
	}
	return n.uk
}

func (n localized) preferring(locale string) []string {
	if locale == localeEN {
		return []string{n.en, n.uk}
	}
	return []string{n.uk, n.en}
}

type defaultCategory struct {
	name localized
	icon string
}

type defaultGroup struct {
	name       localized
	icon       string
	colorStep  int32
	categories []defaultCategory
}

var defaultTaxonomy = []defaultGroup{
	{localized{"Дім", "Home"}, "house", 0, []defaultCategory{
		{localized{"Оренда", "Rent"}, "key"},
		{localized{"Комунальні", "Utilities"}, "lightning"},
		{localized{"Ремонт", "Repairs"}, "hammer"},
	}},
	{localized{"Їжа", "Food"}, "fork-knife", 1, []defaultCategory{
		{localized{"Продукти", "Groceries"}, "basket"},
		{localized{"Кафе", "Cafés"}, "coffee"},
		{localized{"Доставка", "Delivery"}, "moped"},
	}},
	{localized{"Транспорт", "Transport"}, "car", 2, []defaultCategory{
		{localized{"Пальне", "Fuel"}, "gas-pump"},
		{localized{"Таксі", "Taxi"}, "taxi"},
		{localized{"Проїзд", "Public transport"}, "bus"},
	}},
	{localized{"Здоров’я", "Health"}, "heartbeat", 3, []defaultCategory{
		{localized{"Ліки", "Medicine"}, "pill"},
		{localized{"Лікар", "Doctor"}, "stethoscope"},
	}},
	{localized{"Розваги", "Entertainment"}, "confetti", 4, []defaultCategory{
		{localized{"Підписки", "Subscriptions"}, "television"},
		{localized{"Кіно", "Cinema"}, "film-reel"},
		{localized{"Подорожі", "Travel"}, "airplane"},
	}},
}

var defaultIncomeTaxonomy = []defaultGroup{
	{localized{"Дохід", "Income"}, "wallet", 5, []defaultCategory{
		{localized{"Зарплата", "Salary"}, "briefcase"},
		{localized{"Підробіток", "Side work"}, "laptop"},
		{localized{"Інше", "Other"}, "gift"},
	}},
}
