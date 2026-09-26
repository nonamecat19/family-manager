package config

import (
	"slices"
	"testing"
)

func TestCORSAllowedOrigins(t *testing.T) {
	t.Setenv("NOTIFICATIONS_DATABASE_URL", "postgres://x")
	t.Setenv("NOTIFICATIONS_JWKS_URL", "http://auth/jwks")

	t.Setenv("NOTIFICATIONS_CORS_ALLOWED_ORIGINS", "")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORSAllowedOrigins) != 0 {
		t.Fatalf("default allowlist = %v, want empty", cfg.CORSAllowedOrigins)
	}

	t.Setenv("NOTIFICATIONS_CORS_ALLOWED_ORIGINS", "https://app.example.com,tauri://localhost")
	cfg, err = Load()
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"https://app.example.com", "tauri://localhost"}; !slices.Equal(cfg.CORSAllowedOrigins, want) {
		t.Fatalf("allowlist = %v, want %v", cfg.CORSAllowedOrigins, want)
	}

	t.Setenv("NOTIFICATIONS_CORS_ALLOWED_ORIGINS", "*")
	if _, err := Load(); err == nil {
		t.Fatal("a wildcard origin was accepted")
	}
}
