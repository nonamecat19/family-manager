package i18n

import (
	"testing"
	"time"
)

func TestDatesAreWrittenForTheLocaleAndZone(t *testing.T) {
	now := time.Date(2026, time.December, 7, 12, 0, 0, 0, Zone("Europe/Kyiv"))
	at := time.Date(2026, time.December, 6, 22, 5, 0, 0, time.UTC)

	for got, want := range map[string]string{
		UK.ISODate("2026-12-07", now): "7 грудня",
		EN.ISODate("2026-12-07", now): "7 December",
		UK.ISODate("2027-01-02", now): "2 січня 2027 р.",
		EN.ISODate("2027-01-02", now): "2 January 2027",
		UK.DateTime(at, now):          "7 грудня о 00:05",
		EN.DateTime(at, now):          "7 December at 00:05",
		EN.ISODate("soon", now):       "soon",
	} {
		if got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}

func TestAnUnknownZoneFallsBackToKyiv(t *testing.T) {
	for _, name := range []string{"", "Local", "Mars/Olympus"} {
		if got := Zone(name).String(); got != DefaultTimezone {
			t.Errorf("Zone(%q) = %s", name, got)
		}
	}
}
