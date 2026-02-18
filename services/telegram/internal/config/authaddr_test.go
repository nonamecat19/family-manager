package config

import "testing"

func TestAuthInternalAddr(t *testing.T) {
	for name, tc := range map[string]struct {
		set  map[string]string
		want string
	}{
		"derived from the public address": {nil, "http://auth:9090"},
		"explicit wins": {
			map[string]string{"TELEGRAM_AUTH_INTERNAL_ADDR": "http://localhost:9091/"}, "http://localhost:9091",
		},
		"ipv6 host": {map[string]string{"TELEGRAM_AUTH_ADDR": "http://[::1]:8081"}, "http://[::1]:9090"},
	} {
		t.Run(name, func(t *testing.T) {
			env(t, tc.set)
			cfg, err := Load()
			if err != nil {
				t.Fatalf("Load: %v", err)
			}
			if cfg.AuthInternalAddr != tc.want {
				t.Errorf("AuthInternalAddr = %q, want %q", cfg.AuthInternalAddr, tc.want)
			}
		})
	}
}

func TestAuthInternalAddrMustBeDerivableOrSet(t *testing.T) {
	env(t, map[string]string{"TELEGRAM_AUTH_ADDR": "auth:8080"})
	if _, err := Load(); err == nil {
		t.Fatal("an address with no scheme must not silently produce a private address")
	}
}
