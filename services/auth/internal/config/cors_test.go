package config

import (
	"slices"
	"testing"
)

func TestCORSAllowedOrigins(t *testing.T) {
	t.Setenv("AUTH_DATABASE_URL", "postgres://x")
	t.Setenv("AUTH_SIGNING_KEY", "key")

	t.Setenv("AUTH_CORS_ALLOWED_ORIGINS", "")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORSAllowedOrigins) != 0 {
		t.Fatalf("default allowlist = %v, want empty", cfg.CORSAllowedOrigins)
	}

	t.Setenv("AUTH_CORS_ALLOWED_ORIGINS", "https://app.example.com,tauri://localhost")
	cfg, err = Load()
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"https://app.example.com", "tauri://localhost"}; !slices.Equal(cfg.CORSAllowedOrigins, want) {
		t.Fatalf("allowlist = %v, want %v", cfg.CORSAllowedOrigins, want)
	}

	t.Setenv("AUTH_CORS_ALLOWED_ORIGINS", "*")
	if _, err := Load(); err == nil {
		t.Fatal("a wildcard origin was accepted")
	}
}
