package i18n

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"

	"connectrpc.com/connect"

	"github.com/nnc/family-manager/apps/tui/internal/session"
)

var verb = regexp.MustCompile(`%[-+# 0-9.*]*[a-zA-Z]`)

func TestCatalogsHaveTheSameKeysAndPlaceholders(t *testing.T) {
	for key, base := range catalog[Default] {
		for locale, dict := range catalog {
			value, ok := dict[key]
			if !ok || value == "" {
				t.Errorf("locale %q is missing %q", locale, key)
				continue
			}
			if got, want := verb.FindAllString(value, -1), verb.FindAllString(base, -1); !slices.Equal(got, want) {
				t.Errorf("%q: locale %q has placeholders %v, want %v", key, locale, got, want)
			}
		}
	}
	for locale, dict := range catalog {
		if len(dict) != len(catalog[Default]) {
			t.Errorf("locale %q has %d keys, want %d", locale, len(dict), len(catalog[Default]))
		}
	}
}

func TestCommandNamesStayEnglish(t *testing.T) {
	for locale := range catalog {
		usage := For(locale).T(Usage)
		for _, command := range []string{"login", "logout", "whoami"} {
			if !strings.Contains(usage, "\n  "+command+" ") {
				t.Errorf("locale %q usage does not list %q", locale, command)
			}
		}
	}
}

func TestUkrainianAddressesTheUserInLowercase(t *testing.T) {
	capital := regexp.MustCompile(`[^.?!…\n]\s+(Ви|Вас|Вам|Ваш)`)
	for key, value := range catalog[UK] {
		if capital.MatchString(value) {
			t.Errorf("%q capitalizes the address mid-sentence: %q", key, value)
		}
	}
}

func TestResolveOrder(t *testing.T) {
	cases := []struct {
		flag, account, lang string
		want                Locale
	}{
		{"en", "uk", "uk_UA.UTF-8", EN},
		{"uk", "en", "en_US.UTF-8", UK},
		{"de", "en", "en_US.UTF-8", UK},
		{"", "en", "uk_UA.UTF-8", EN},
		{"", "", "en_GB.UTF-8", EN},
		{"", "", "en", EN},
		{"", "", "uk_UA", UK},
		{"", "", "C.UTF-8", UK},
		{"", "", "de_DE.UTF-8", UK},
		{"", "", "", UK},
	}
	for _, c := range cases {
		if got := Resolve(c.flag, c.account, c.lang); got != c.want {
			t.Errorf("Resolve(%q, %q, %q) = %q, want %q", c.flag, c.account, c.lang, got, c.want)
		}
	}
}

func TestDescribeNeverShowsServerText(t *testing.T) {
	secret := errors.New("pq: relation does not exist")
	cases := []struct {
		err  error
		want Key
	}{
		{fmt.Errorf("wrapped: %w", session.ErrDenied), Denied},
		{session.ErrExpired, Expired},
		{session.ErrLoggedOut, SessionEnded},
		{connect.NewError(connect.CodeUnavailable, secret), Unreachable},
		{fmt.Errorf("list notes: %w", connect.NewError(connect.CodeResourceExhausted, secret)), TooMany},
		{connect.NewError(connect.CodeNotFound, secret), NotFound},
		{connect.NewError(connect.CodeInvalidArgument, secret), Failed},
	}
	p := For(EN)
	for _, c := range cases {
		if got := p.Describe(c.err); got != p.T(c.want) {
			t.Errorf("Describe(%v) = %q, want %q", c.err, got, p.T(c.want))
		}
	}
	internal := connect.NewError(connect.CodeInternal, errors.New("internal error (ref abc123)"))
	if got := p.Describe(internal); got != p.T(Failed)+" "+p.T(Reference, "abc123") {
		t.Errorf("internal error = %q, want the generic message with its reference", got)
	}
	if got := p.Describe(p.Error(RunLogin)); got != p.T(RunLogin) {
		t.Errorf("shown error = %q", got)
	}
}
