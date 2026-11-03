package notify

import (
	"context"
	"log/slog"
	"time"

	financev1 "github.com/nnc/family-manager/sdk/go/finance/v1"
	familyclient "github.com/nnc/family-manager/services/notifications/internal/family"
	"github.com/nnc/family-manager/services/notifications/internal/i18n"
)

const defaultTimezone = "Europe/Kyiv"

type Settings interface {
	SettingsOf(ctx context.Context, userID string) (familyclient.Settings, error)
}

type reader struct {
	locale i18n.Locale
	zone   *time.Location
}

type text func(r reader) (title, body string)

func plain(title, body i18n.Key, args ...any) text {
	return func(r reader) (string, string) {
		return r.locale.T(title), r.locale.T(body, args...)
	}
}

func (r reader) money(m *financev1.Money) string {
	return r.locale.Money(m.GetAmountMinor(), m.GetCurrencyCode())
}

func (n *Notifier) readerOf(ctx context.Context, userID string) reader {
	var settings familyclient.Settings
	if n.settings != nil {
		found, err := n.settings.SettingsOf(ctx, userID)
		if err != nil {
			n.log.WarnContext(ctx, "settings lookup failed; using the default language and time zone",
				slog.String("user_id", userID), slog.String("error", err.Error()))
		} else {
			settings = found
		}
	}
	return reader{locale: i18n.Match(settings.Locale), zone: zoneOf(settings.Timezone)}
}

func zoneOf(name string) *time.Location {
	for _, candidate := range []string{name, defaultTimezone} {
		if candidate == "" || candidate == "Local" {
			continue
		}
		if zone, err := time.LoadLocation(candidate); err == nil {
			return zone
		}
	}
	return time.UTC
}
