package bot

import (
	"context"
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

func TestCommandDescriptionsAreRegisteredInBothLanguages(t *testing.T) {
	f := newFixture(t)
	if err := f.bot.Connect(context.Background()); err != nil {
		t.Fatalf("Connect: %v", err)
	}

	help := func(language string) string {
		for _, c := range f.api.Menus[language] {
			if c.Command == "help" {
				return c.Description
			}
		}
		return ""
	}
	for language, locale := range map[string]i18n.Locale{"": i18n.UK, "uk": i18n.UK, "en": i18n.EN} {
		if got, want := help(language), i18n.T(locale, i18n.HelpHelp); got != want {
			t.Errorf("menu %q: help = %q, want %q", language, got, want)
		}
	}
}
