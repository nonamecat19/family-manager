package bot

import (
	"context"
	"errors"
)

var errBoom = errors.New("boom")

type fakePrefs struct {
	locale string
	zone   string
	saved  []string
	err    error
}

func (f *fakePrefs) Locale(context.Context, string) (string, error) {
	if f.err != nil {
		return "", f.err
	}
	return f.locale, nil
}

func (f *fakePrefs) Timezone(context.Context, string) (string, error) {
	if f.err != nil {
		return "", f.err
	}
	return f.zone, nil
}

func (f *fakePrefs) SetLocale(_ context.Context, _, locale string) (string, error) {
	if f.err != nil {
		return "", f.err
	}
	f.saved = append(f.saved, locale)
	f.locale = locale
	return locale, nil
}
