package events

import (
	"testing"
	"time"

	"github.com/nats-io/nats.go/jetstream"
)

func TestStreamConfigDedupeWindowCoversTheLongestRelayBackoff(t *testing.T) {
	const longestRelayBackoff = time.Hour
	cfg := StreamConfig("finance")
	if cfg.Duplicates < longestRelayBackoff {
		t.Fatalf("duplicates window %s is shorter than relay backoff %s", cfg.Duplicates, longestRelayBackoff)
	}
	if cfg.Name != "FINANCE" || len(cfg.Subjects) != 1 || cfg.Subjects[0] != "finance.>" {
		t.Fatalf("unexpected stream identity: %+v", cfg)
	}
	if cfg.MaxAge != 30*24*time.Hour || cfg.Storage != jetstream.FileStorage || cfg.Retention != jetstream.LimitsPolicy {
		t.Fatalf("stream config drifted from the existing definition: %+v", cfg)
	}
}

func TestConnectRetriesAFailedFirstConnectionWhenAsked(t *testing.T) {
	cfg := Config{URL: "nats://127.0.0.1:1", Name: "test", ConnectTimeout: 200 * time.Millisecond}
	if _, err := Connect(cfg); err == nil {
		t.Fatal("expected an error without retry")
	}
	cfg.RetryOnFailedConnect = true
	bus, err := Connect(cfg)
	if err != nil {
		t.Fatalf("retrying connect returned %v", err)
	}
	defer bus.conn.Close()
	if bus.conn.IsConnected() {
		t.Fatal("nothing listens, connection must be pending")
	}
}
