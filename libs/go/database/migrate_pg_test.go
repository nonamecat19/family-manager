package database

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var lockTestMigrations = fstest.MapFS{
	"m/000001_first.up.sql":  {Data: []byte("CREATE TABLE first (id INT); SELECT pg_sleep(0.5);")},
	"m/000002_second.up.sql": {Data: []byte("CREATE TABLE second (id INT);")},
}

func scratchDatabase(t *testing.T) string {
	t.Helper()
	admin := os.Getenv("DATABASE_TEST_DATABASE_URL")
	if admin == "" {
		if os.Getenv("REQUIRE_INTEGRATION") != "" {
			t.Fatal("DATABASE_TEST_DATABASE_URL not set")
		}
		t.Skip("DATABASE_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, admin)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	name := fmt.Sprintf("migrate_test_%d", time.Now().UnixNano())
	if _, err := pool.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create database: %v", err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Errorf("drop database: %v", err)
		}
		pool.Close()
	})
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	u.Path = "/" + name
	return u.String()
}

func singleConnPool(t *testing.T, dsn string) *pgxpool.Pool {
	t.Helper()
	pool, err := Connect(context.Background(), Config{URL: dsn, MaxConns: 1})
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestMigrateConcurrentRunsApplyEachMigrationOnce(t *testing.T) {
	dsn := scratchDatabase(t)
	pools := []*pgxpool.Pool{singleConnPool(t, dsn), singleConnPool(t, dsn)}
	ran := make([][]int64, len(pools))
	errs := make([]error, len(pools))

	var wg sync.WaitGroup
	for i, pool := range pools {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ran[i], errs[i] = Migrate(context.Background(), pool, lockTestMigrations, "m")
		}()
	}
	wg.Wait()

	if err := errors.Join(errs...); err != nil {
		t.Fatalf("concurrent migrate: %v", err)
	}
	if total := len(ran[0]) + len(ran[1]); total != 2 {
		t.Errorf("ran %v and %v, want each migration exactly once", ran[0], ran[1])
	}
	for _, pool := range pools {
		var held int
		if err := pool.QueryRow(context.Background(),
			`SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted`).Scan(&held); err != nil {
			t.Fatalf("read locks: %v", err)
		}
		if held != 0 {
			t.Errorf("%d advisory locks still held after migrating", held)
		}
	}
}

func TestMigrateGivesUpWhenTheLockIsHeld(t *testing.T) {
	dsn := scratchDatabase(t)
	ctx := context.Background()
	holder := singleConnPool(t, dsn)
	if _, err := holder.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationLockKey); err != nil {
		t.Fatalf("hold lock: %v", err)
	}
	pool := singleConnPool(t, dsn)

	started := time.Now()
	_, err := migrate(ctx, pool, lockTestMigrations, "m", 500*time.Millisecond)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want a lock timeout", err)
	}
	if elapsed := time.Since(started); elapsed > 5*time.Second {
		t.Errorf("gave up after %s", elapsed)
	}
	if err := pool.Ping(ctx); err != nil {
		t.Errorf("pool unusable after the timeout: %v", err)
	}
}

func TestVerifyModeNeverWritesAndRejectsPending(t *testing.T) {
	dsn := scratchDatabase(t)
	ctx := context.Background()
	pool := singleConnPool(t, dsn)

	if _, err := RunMigrations(ctx, pool, MigrationVerify, false, lockTestMigrations, "m"); err == nil {
		t.Fatal("verify accepted an empty database")
	}
	var tables int
	if err := pool.QueryRow(ctx,
		`SELECT count(*) FROM pg_tables WHERE schemaname = 'public'`).Scan(&tables); err != nil {
		t.Fatalf("count tables: %v", err)
	}
	if tables != 0 {
		t.Fatalf("verify created %d tables", tables)
	}

	applied, err := RunMigrations(ctx, pool, MigrationVerify, true, lockTestMigrations, "m")
	if err != nil || len(applied) != 2 {
		t.Fatalf("forced apply = %v, %v", applied, err)
	}
	if _, err := RunMigrations(ctx, pool, MigrationVerify, false, lockTestMigrations, "m"); err != nil {
		t.Errorf("verify after apply: %v", err)
	}
	grown := fstest.MapFS{"m/000003_third.up.sql": {Data: []byte("SELECT 1;")}}
	for name, file := range lockTestMigrations {
		grown[name] = file
	}
	if err := VerifyMigrations(ctx, pool, grown, "m"); err == nil {
		t.Error("verify accepted a pending migration")
	}
}

func TestParseMigrationMode(t *testing.T) {
	for value, want := range map[string]MigrationMode{"": MigrationApply, "apply": MigrationApply, "verify": MigrationVerify} {
		if got, err := ParseMigrationMode(value); err != nil || got != want {
			t.Errorf("ParseMigrationMode(%q) = %q, %v", value, got, err)
		}
	}
	if _, err := ParseMigrationMode("off"); err == nil {
		t.Error("an unknown mode must be rejected, not treated as apply")
	}
}
