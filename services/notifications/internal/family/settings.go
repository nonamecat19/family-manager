package family

import (
	"context"
	"sync"
	"time"

	"connectrpc.com/connect"

	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

const maxCachedSettings = 1024

type Settings struct {
	Locale   string
	Timezone string
}

type SettingsSource interface {
	SettingsOf(ctx context.Context, userID string) (Settings, error)
}

func (c *Client) SettingsOf(ctx context.Context, userID string) (Settings, error) {
	res, err := c.client.GetUserSettings(ctx,
		connect.NewRequest(&familyv1.GetUserSettingsRequest{UserId: userID}))
	if err != nil {
		return Settings{}, err
	}
	return Settings{
		Locale:   res.Msg.GetSettings().GetLocale(),
		Timezone: res.Msg.GetSettings().GetTimezone(),
	}, nil
}

type cachedSettings struct {
	settings Settings
	expires  time.Time
}

type SettingsCache struct {
	source SettingsSource
	ttl    time.Duration
	now    func() time.Time

	mu      sync.Mutex
	entries map[string]cachedSettings
}

func NewSettingsCache(source SettingsSource, ttl time.Duration) *SettingsCache {
	return &SettingsCache{source: source, ttl: ttl, now: time.Now, entries: map[string]cachedSettings{}}
}

func (c *SettingsCache) SettingsOf(ctx context.Context, userID string) (Settings, error) {
	c.mu.Lock()
	entry, ok := c.entries[userID]
	c.mu.Unlock()
	if ok && c.now().Before(entry.expires) {
		return entry.settings, nil
	}

	settings, err := c.source.SettingsOf(ctx, userID)
	if err != nil {
		return Settings{}, err
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.entries) >= maxCachedSettings {
		clear(c.entries)
	}
	c.entries[userID] = cachedSettings{settings: settings, expires: c.now().Add(c.ttl)}
	return settings, nil
}
