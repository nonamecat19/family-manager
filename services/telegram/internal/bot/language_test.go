package bot

import (
	"testing"

	"github.com/nnc/family-manager/services/telegram/internal/i18n"
	"github.com/nnc/family-manager/services/telegram/internal/telegram"
)

func TestBeforeLinkingTheLanguageTelegramReportsIsUsed(t *testing.T) {
	for code, want := range map[string]i18n.Locale{"en": i18n.EN, "en-US": i18n.EN, "uk": i18n.UK, "de": i18n.UK, "": i18n.UK} {
		c := &Context{From: telegram.User{LanguageCode: code}}
		if got := c.Locale(); got != want {
			t.Errorf("language %q: locale = %q, want %q", code, got, want)
		}
	}
}

func TestTheAccountLanguageWinsOverTelegrams(t *testing.T) {
	c := &Context{From: telegram.User{LanguageCode: "en"}, locale: i18n.UK}
	if got := c.Locale(); got != i18n.UK {
		t.Errorf("locale = %q, want uk", got)
	}
}
