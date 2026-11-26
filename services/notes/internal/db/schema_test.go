package dbfs

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/services/notes/db"
)

var update = flag.Bool("update", false, "rewrite schema.sql from the database in NOTES_SCHEMA_FLYWAY_URL")

const flywayMigrations = "../../src/main/resources/db/migration"

var flywayFile = regexp.MustCompile(`^V(\d+)__\w+\.sql$`)

func TestNormalizeDump(t *testing.T) {
	in := strings.Join([]string{
		"--",
		"-- PostgreSQL database dump",
		"--",
		"",
		`\restrict abc`,
		"",
		"SET lock_timeout = 0;",
		"SELECT pg_catalog.set_config('search_path', '', false);",
		"",
		"",
		"",
		"CREATE TABLE public.notes (",
		"    id bigint NOT NULL",
		");",
		"CREATE INDEX x ON public.notes USING gin (title public.gin_trgm_ops);",
		"CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;",
		`\unrestrict abc`,
		"",
	}, "\n")
	want := strings.Join([]string{
		"SET lock_timeout = 0;",
		"",
		"CREATE TABLE notes (",
		"    id bigint NOT NULL",
		");",
		"CREATE INDEX x ON notes USING gin (title gin_trgm_ops);",
		"CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;",
		"",
	}, "\n")
	if got := string(NormalizeDump([]byte(in))); got != want {
		t.Fatalf("NormalizeDump =\n%s\nwant\n%s", got, want)
	}
	if again := NormalizeDump([]byte(want)); string(again) != want {
		t.Fatal("NormalizeDump is not idempotent")
	}
}

func TestSnapshotHoldsEveryFlywayTable(t *testing.T) {
	snapshot := readSnapshot(t)
	tables := regexp.MustCompile(`(?m)^CREATE TABLE (\w+) \(`).FindAllSubmatch(snapshot, -1)
	if len(tables) != 17 {
		t.Fatalf("schema.sql creates %d tables, want the 17 of Flyway V%d", len(tables), FlywayBaseline)
	}
	for _, m := range tables {
		if string(m[1]) == "flyway_schema_history" || string(m[1]) == "public" {
			t.Fatalf("schema.sql creates %s", m[1])
		}
	}
	if bytes.Contains(snapshot, []byte("public.")) || bytes.Contains(snapshot, []byte(`\restrict`)) {
		t.Fatal("schema.sql is not normalized")
	}
	if !bytes.Equal(NormalizeDump(snapshot), snapshot) {
		t.Fatal("schema.sql changes under NormalizeDump")
	}
}

func TestFlywayStopsAtTheBaseline(t *testing.T) {
	versions := flywayVersions(t)
	if versions[len(versions)-1].version != FlywayBaseline {
		t.Fatalf("the Java service has Flyway V%d; the snapshot and FlywayBaseline are V%d: re-dump schema.sql",
			versions[len(versions)-1].version, FlywayBaseline)
	}
}

func TestSnapshotMatchesTheFlywayDatabase(t *testing.T) {
	dsn := os.Getenv("NOTES_SCHEMA_FLYWAY_URL")
	if dsn == "" {
		t.Skip("NOTES_SCHEMA_FLYWAY_URL (a database the Java service migrated with Flyway) is not set")
	}
	ctx := testContext(t)
	conn := connect(ctx, t, dsn)
	var version string
	var failed int
	err := conn.QueryRow(ctx, `SELECT
		(SELECT version FROM flyway_schema_history WHERE success AND version IS NOT NULL
		 ORDER BY installed_rank DESC LIMIT 1),
		(SELECT count(*) FROM flyway_schema_history WHERE NOT success)`).Scan(&version, &failed)
	if err != nil {
		t.Fatalf("read flyway_schema_history: %v", err)
	}
	if version != strconv.Itoa(FlywayBaseline) || failed != 0 {
		t.Fatalf("Flyway is at V%s with %d failed migrations, want V%d", version, failed, FlywayBaseline)
	}

	dump := normalizedDump(ctx, t, conn, dsn)
	if *update {
		if err := os.WriteFile(SchemaFile, dump, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	compare(t, "the Flyway database", dump, readSnapshot(t))
}

func TestSnapshotMatchesTheRawFlywayFiles(t *testing.T) {
	ctx := testContext(t)
	dsn := scratchDatabase(ctx, t)
	conn := connect(ctx, t, dsn)
	for _, m := range flywayVersions(t) {
		body, err := os.ReadFile(m.path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := conn.Exec(ctx, string(body)); err != nil {
			t.Fatalf("apply %s: %v", filepath.Base(m.path), err)
		}
	}
	compare(t, "V1-V17 applied in order", normalizedDump(ctx, t, conn, dsn), readSnapshot(t))
}

func TestSnapshotRoundTrips(t *testing.T) {
	ctx := testContext(t)
	dsn := scratchDatabase(ctx, t)
	conn := connect(ctx, t, dsn)
	snapshot := readSnapshot(t)
	if _, err := conn.Exec(ctx, string(snapshot)); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	compare(t, "schema.sql applied to an empty database", normalizedDump(ctx, t, conn, dsn), snapshot)
}

func TestMembershipEndedMatchesJava(t *testing.T) {
	ctx := testContext(t)
	dsn := scratchDatabase(ctx, t)
	conn := connect(ctx, t, dsn)
	if _, err := conn.Exec(ctx, string(readSnapshot(t))); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	family := pgconv.MustUUID("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60")
	removed := pgconv.MustUUID("0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d")
	joined := pgconv.MustUUID("1d0b2c3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e")
	unknown := pgconv.MustUUID("2e1c3d4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5")
	_, err := conn.Exec(ctx, `INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
		VALUES ($1, $2, 5, true), ($1, $3, 9, false)`, family, removed, joined)
	if err != nil {
		t.Fatal(err)
	}
	q := db.New(conn)
	cases := []struct {
		user       pgtype.UUID
		generation int64
		want       bool
	}{
		{removed, 4, true},
		{removed, 5, false},
		{removed, 0, true},
		{joined, 0, false},
		{unknown, 0, false},
	}
	for _, c := range cases {
		got, err := q.MembershipEnded(ctx, db.MembershipEndedParams{FamilyID: family, UserID: c.user, Generation: c.generation})
		if err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("MembershipEnded(%s, %d) = %v, want %v", pgconv.UUIDString(c.user), c.generation, got, c.want)
		}
	}
}

type flywayMigration struct {
	version int
	path    string
}

func flywayVersions(t *testing.T) []flywayMigration {
	t.Helper()
	entries, err := os.ReadDir(flywayMigrations)
	if errors.Is(err, fs.ErrNotExist) {
		t.Skip("the Flyway migrations are gone; the baseline migration is the schema's source now")
	}
	if err != nil {
		t.Fatal(err)
	}
	var out []flywayMigration
	for _, e := range entries {
		m := flywayFile.FindStringSubmatch(e.Name())
		if m == nil {
			t.Fatalf("unexpected file %s in %s", e.Name(), flywayMigrations)
		}
		v, _ := strconv.Atoi(m[1])
		out = append(out, flywayMigration{version: v, path: filepath.Join(flywayMigrations, e.Name())})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].version < out[j].version })
	for i, m := range out {
		if m.version != i+1 {
			t.Fatalf("Flyway versions are not V1..V%d without gaps: %v", len(out), out)
		}
	}
	return out
}

func readSnapshot(t *testing.T) []byte {
	t.Helper()
	body, err := os.ReadFile(SchemaFile)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func testContext(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	return ctx
}

func connect(ctx context.Context, t *testing.T, dsn string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.WithoutCancel(ctx)) })
	return conn
}

func scratchDatabase(ctx context.Context, t *testing.T) string {
	t.Helper()
	return scratchDatabaseFrom(ctx, t, "")
}

func scratchDatabaseFrom(ctx context.Context, t *testing.T, template string) string {
	t.Helper()
	admin := os.Getenv("NOTES_TEST_DATABASE_URL")
	if admin == "" {
		requireIntegration(t, "NOTES_TEST_DATABASE_URL (a role that may create databases) is not set")
	}
	conn := connect(ctx, t, admin)
	var suffix [6]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "notes_schema_" + hex.EncodeToString(suffix[:])
	create := "CREATE DATABASE " + name
	if template != "" {
		create += " TEMPLATE " + pgx.Identifier{template}.Sanitize()
	}
	if _, err := conn.Exec(ctx, create); err != nil {
		t.Fatalf("create scratch database: %v", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		_, _ = conn.Exec(ctx, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	return u.String()
}

func requireIntegration(t *testing.T, reason string) {
	t.Helper()
	if os.Getenv("REQUIRE_INTEGRATION") != "" {
		t.Fatalf("%s, and REQUIRE_INTEGRATION is set", reason)
	}
	t.Skip(reason)
}

func normalizedDump(ctx context.Context, t *testing.T, conn *pgx.Conn, dsn string) []byte {
	t.Helper()
	dump, reason := pgDump(ctx, t, conn, dsn)
	if reason != "" {
		t.Skip(reason)
	}
	return dump
}

func pgDump(ctx context.Context, t *testing.T, conn *pgx.Conn, dsn string, extra ...string) ([]byte, string) {
	t.Helper()
	bin := os.Getenv("NOTES_PG_DUMP")
	if bin == "" {
		bin = "pg_dump"
	}
	path, err := exec.LookPath(bin)
	if err != nil {
		return nil, fmt.Sprintf("%s is not installed", bin)
	}
	version, err := exec.CommandContext(ctx, path, "--version").Output()
	if err != nil {
		t.Fatal(err)
	}
	var server int
	if err := conn.QueryRow(ctx, "SELECT current_setting('server_version_num')::int / 10000").Scan(&server); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(version), fmt.Sprintf(" %d.", server)) {
		return nil, fmt.Sprintf("pg_dump (%s) is not the server's major version %d", strings.TrimSpace(string(version)), server)
	}
	args := append(strings.Fields(SchemaDumpArguments), extra...)
	args = append(args, "--dbname", dsn)
	out, err := exec.CommandContext(ctx, path, args...).Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			t.Fatalf("pg_dump: %v: %s", err, exit.Stderr)
		}
		t.Fatalf("pg_dump: %v", err)
	}
	return NormalizeDump(out), ""
}

func compare(t *testing.T, what string, got, want []byte) {
	t.Helper()
	if bytes.Equal(got, want) {
		return
	}
	gotLines, wantLines := strings.Split(string(got), "\n"), strings.Split(string(want), "\n")
	for i := 0; i < len(gotLines) || i < len(wantLines); i++ {
		var g, w string
		if i < len(gotLines) {
			g = gotLines[i]
		}
		if i < len(wantLines) {
			w = wantLines[i]
		}
		if g != w {
			t.Fatalf("%s differs at line %d:\n got: %q\nwant: %q", what, i+1, g, w)
		}
	}
}
