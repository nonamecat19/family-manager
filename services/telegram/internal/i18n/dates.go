package i18n

import "time"

const DefaultTimezone = "Europe/Kyiv"

var monthsOfDay = map[Locale][12]string{
	EN: months[EN],
	UK: {"січня", "лютого", "березня", "квітня", "травня", "червня",
		"липня", "серпня", "вересня", "жовтня", "листопада", "грудня"},
}

func Zone(name string) *time.Location {
	for _, candidate := range []string{name, DefaultTimezone} {
		if candidate == "" || candidate == "Local" {
			continue
		}
		if zone, err := time.LoadLocation(candidate); err == nil {
			return zone
		}
	}
	return time.UTC
}

func (l Locale) Date(day, now time.Time) string {
	table, ok := monthsOfDay[l]
	if !ok {
		table = monthsOfDay[Default]
	}
	month := table[int(day.Month())-1]
	if day.Year() == now.Year() {
		return T(l, DateDay, day.Day(), month)
	}
	return T(l, DateDayYear, day.Day(), month, day.Year())
}

func (l Locale) ISODate(value string, now time.Time) string {
	day, err := time.Parse(time.DateOnly, value)
	if err != nil {
		return value
	}
	return l.Date(day, now)
}

func (l Locale) DateTime(at, now time.Time) string {
	local := at.In(now.Location())
	return T(l, DateAndTime, l.Date(local, now), local.Format("15:04"))
}
