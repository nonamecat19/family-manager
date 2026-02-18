package database

import "testing"

func TestPoolConfigKeepsTheDriverDefaultUnlessSet(t *testing.T) {
	const url = "postgres://u@localhost:5432/db"
	unset, err := poolConfig(Config{URL: url})
	if err != nil {
		t.Fatalf("poolConfig: %v", err)
	}
	fromURL, err := poolConfig(Config{URL: url + "?pool_max_conns=7"})
	if err != nil {
		t.Fatalf("poolConfig: %v", err)
	}
	set, err := poolConfig(Config{URL: url + "?pool_max_conns=7", MaxConns: 3})
	if err != nil {
		t.Fatalf("poolConfig: %v", err)
	}
	if unset.MaxConns < 4 || fromURL.MaxConns != 7 || set.MaxConns != 3 {
		t.Errorf("MaxConns unset=%d url=%d set=%d", unset.MaxConns, fromURL.MaxConns, set.MaxConns)
	}
}

func TestParseMaxConns(t *testing.T) {
	for value, want := range map[string]int32{"": 0, "1": 1, "12": 12} {
		if got, err := ParseMaxConns(value); err != nil || got != want {
			t.Errorf("ParseMaxConns(%q) = %d, %v; want %d", value, got, err, want)
		}
	}
	for _, value := range []string{"0", "-1", "four", "4.5", "99999999999"} {
		if _, err := ParseMaxConns(value); err == nil {
			t.Errorf("ParseMaxConns(%q) accepted", value)
		}
	}
}
