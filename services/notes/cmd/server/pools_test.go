package main

import (
	"context"
	"errors"
	"testing"
)

func TestWriteConnsKeepTheBudget(t *testing.T) {
	for budget, want := range map[int32]int32{10: 8, 4: 2, 3: 3, 1: 1} {
		if got := writeConns(budget); got != want {
			t.Errorf("writeConns(%d) = %d, want %d", budget, got, want)
		}
	}
}

type pingResult struct{ err error }

func (p pingResult) Ping(context.Context) error { return p.err }

func TestReadinessPingsBothPools(t *testing.T) {
	broken := errors.New("membership pool down")
	if err := (pingers{pingResult{}, pingResult{broken}}).Ping(context.Background()); !errors.Is(err, broken) {
		t.Fatalf("a broken membership pool did not fail the ping: %v", err)
	}
	if err := (pingers{pingResult{}, pingResult{}}).Ping(context.Background()); err != nil {
		t.Fatalf("healthy pools failed the ping: %v", err)
	}
}
