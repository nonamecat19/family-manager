package family

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect"

	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
	"github.com/nnc/family-manager/sdk/go/family/v1/familyv1connect"
)

type countingSource struct {
	calls    int
	settings Settings
	err      error
}

func (s *countingSource) SettingsOf(context.Context, string) (Settings, error) {
	s.calls++
	return s.settings, s.err
}

func TestSettingsAreCachedUntilTheyExpire(t *testing.T) {
	source := &countingSource{settings: Settings{Locale: "en"}}
	now := time.Date(2026, time.December, 7, 12, 0, 0, 0, time.UTC)
	cache := NewSettingsCache(source, time.Minute)
	cache.now = func() time.Time { return now }

	for range 3 {
		got, err := cache.SettingsOf(context.Background(), "ada")
		if err != nil || got.Locale != "en" {
			t.Fatalf("SettingsOf = %+v, %v", got, err)
		}
	}
	if source.calls != 1 {
		t.Fatalf("calls = %d, want 1", source.calls)
	}

	source.settings = Settings{Locale: "uk"}
	now = now.Add(time.Minute)
	if got, _ := cache.SettingsOf(context.Background(), "ada"); got.Locale != "uk" {
		t.Fatalf("expired entry returned %+v", got)
	}
}

func TestSettingsFailuresAreNotCached(t *testing.T) {
	source := &countingSource{err: errors.New("down")}
	cache := NewSettingsCache(source, time.Minute)

	for range 2 {
		if _, err := cache.SettingsOf(context.Background(), "ada"); err == nil {
			t.Fatal("SettingsOf = nil error")
		}
	}
	if source.calls != 2 {
		t.Fatalf("calls = %d, want 2", source.calls)
	}
}

type settingsService struct {
	familyv1connect.UnimplementedFamilyServiceHandler
}

func (settingsService) GetUserSettings(
	_ context.Context, req *connect.Request[familyv1.GetUserSettingsRequest],
) (*connect.Response[familyv1.GetUserSettingsResponse], error) {
	return connect.NewResponse(&familyv1.GetUserSettingsResponse{Settings: &familyv1.UserSettings{
		UserId: req.Msg.GetUserId(), Locale: "en", Timezone: "Europe/London",
	}}), nil
}

func TestClientReadsLocaleAndTimezone(t *testing.T) {
	mux := http.NewServeMux()
	mux.Handle(familyv1connect.NewFamilyServiceHandler(settingsService{}))
	server := httptest.NewServer(mux)
	defer server.Close()

	got, err := New(server.URL, 0).SettingsOf(context.Background(), "ada")
	if err != nil || got != (Settings{Locale: "en", Timezone: "Europe/London"}) {
		t.Fatalf("SettingsOf = %+v, %v", got, err)
	}
}
