package pgtest

import (
	"context"
	"fmt"
	"testing"
	"testing/fstest"
)

type stop struct{ kind, msg string }

type recordingTB struct {
	testing.TB
	cleanups []func()
}

func (r *recordingTB) Helper() {}

func (r *recordingTB) Skip(args ...any) { panic(stop{"skip", fmt.Sprint(args...)}) }

func (r *recordingTB) Fatal(args ...any) { panic(stop{"fatal", fmt.Sprint(args...)}) }

func (r *recordingTB) Cleanup(f func()) { r.cleanups = append(r.cleanups, f) }

func outcome(f func()) (got stop) {
	defer func() {
		r := recover()
		s, ok := r.(stop)
		if r != nil && !ok {
			panic(r)
		}
		if ok {
			got = s
		}
	}()
	f()
	return stop{"ran", ""}
}

const unsetVar = "PGTEST_UNSET_TEST_DATABASE_URL"

func TestPoolSkipsWhenTheVariableIsUnset(t *testing.T) {
	t.Setenv(unsetVar, "")
	t.Setenv(RequireEnv, "")
	got := outcome(func() { Pool(&recordingTB{}, unsetVar, nil, "") })
	if got != (stop{"skip", unsetVar + " not set"}) {
		t.Fatalf("outcome = %+v, want a skip naming the variable", got)
	}
}

func TestPoolFailsWhenIntegrationIsRequired(t *testing.T) {
	t.Setenv(unsetVar, "")
	t.Setenv(RequireEnv, "1")
	got := outcome(func() { Pool(&recordingTB{}, unsetVar, nil, "") })
	if got != (stop{"fatal", unsetVar + " not set"}) {
		t.Fatalf("outcome = %+v, want a fatal naming the variable", got)
	}
}

func TestPoolFailsOnABadURL(t *testing.T) {
	t.Setenv(unsetVar, "not a url ::")
	got := outcome(func() { Pool(&recordingTB{}, unsetVar, nil, "") })
	if got.kind != "fatal" {
		t.Fatalf("outcome = %+v, want fatal", got)
	}
}

func TestUUIDIsValidAndRandom(t *testing.T) {
	a, b := UUID(t), UUID(t)
	if !a.Valid || !b.Valid {
		t.Fatal("UUID returned an invalid value")
	}
	if a.Bytes == b.Bytes {
		t.Fatal("two UUIDs are equal")
	}
}

func TestPoolConnectsAndMigrates(t *testing.T) {
	URL(t, "DATABASE_TEST_DATABASE_URL")
	migrations := fstest.MapFS{
		"m/000001_probe.up.sql": {Data: []byte("CREATE TABLE IF NOT EXISTS pgtest_probe (id INT)")},
	}
	rec := &recordingTB{TB: t}
	pool := Pool(rec, "DATABASE_TEST_DATABASE_URL", migrations, "m")
	if len(rec.cleanups) != 1 {
		t.Fatalf("cleanups = %d, want the pool close", len(rec.cleanups))
	}
	var n int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM information_schema.tables WHERE table_name = 'pgtest_probe'").Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("pgtest_probe tables = %d, want the migration applied", n)
	}
	rec.cleanups[0]()
	if err := pool.Ping(context.Background()); err == nil {
		t.Fatal("the registered cleanup did not close the pool")
	}
}
