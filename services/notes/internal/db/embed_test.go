package dbfs

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database"
)

const (
	baselineFile   = "000001_baseline.up.sql"
	dropFlywayFile = "000002_drop_flyway_history.up.sql"
)

var (
	baselineCreate  = regexp.MustCompile(`(?s)\n        EXECUTE \$schema\$\n(.*?)\$schema\$;\n`)
	baselineHistory = regexp.MustCompile(`\('(\d+)', '(V\d+__\w+\.sql)', (-?\d+)\)`)
	snapshotSession = regexp.MustCompile(`(?m)^(SET |COMMENT ON EXTENSION ).*\n`)
)

const flywayHistoryTable = `CREATE TABLE flyway_schema_history (
    installed_rank integer NOT NULL,
    version character varying(50),
    description character varying(200) NOT NULL,
    type character varying(20) NOT NULL,
    script character varying(1000) NOT NULL,
    checksum integer,
    installed_by character varying(100) NOT NULL,
    installed_on timestamp without time zone DEFAULT now() NOT NULL,
    execution_time integer NOT NULL,
    success boolean NOT NULL,
    CONSTRAINT flyway_schema_history_pk PRIMARY KEY (installed_rank)
);
CREATE INDEX flyway_schema_history_s_idx ON flyway_schema_history USING btree (success);`

const recordFlyway = `INSERT INTO flyway_schema_history
	(installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
	VALUES ($1, $2, $3, 'SQL', $4, $5, 'notes', 1, $6)`

const seedRows = `
INSERT INTO groups (id, title, color, version, created_at, updated_at, family_id)
VALUES (1, 'Дім', 'green', 1, now(), now(), '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60');
INSERT INTO notes (id, title, content, status, priority, version, created_at, updated_at, family_id, group_id)
VALUES (1, 'Покупки', 'молоко, хліб', 'ACTIVE', 'NORMAL', 3, now(), now(), '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', 1),
       (2, 'Plans', 'trip', 'ACTIVE', 'HIGH', 1, now(), now(), '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', NULL);
INSERT INTO note_comments (id, family_id, note_id, author_user_id, body, version, created_at, updated_at)
VALUES (1, '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', 1, '0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', 'ok', 1, now(), now());
INSERT INTO note_versions (id, family_id, note_id, title, blocks, created_at)
VALUES (1, '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', 1, 'Покупки', '[]', now());
INSERT INTO note_stars (note_id, user_id) VALUES (1, '0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d');
INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
VALUES ('6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', '0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', 4, false);
INSERT INTO note_event_outbox (id, subject, payload)
VALUES ('2e1c3d4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5', 'notes.note.shared', '\x0a01'::bytea);
INSERT INTO shares (id, family_id, subject, permission, granted_by_user_id, version, created_at, updated_at, note_id, member_user_id)
VALUES (1, '6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60', 1, 1, '0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', 1, now(), now(), 1,
        '1d0b2c3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e');`

const catalogQuery = `
WITH rels AS (
	SELECT c.oid, c.relname, c.relkind
	FROM pg_class c
	JOIN pg_namespace n ON n.oid = c.relnamespace
	WHERE n.nspname = 'public'
	  AND c.relname NOT IN ('flyway_schema_history', 'flyway_schema_history_pk', 'flyway_schema_history_s_idx',
	                        'schema_migrations', 'schema_migrations_pkey')
	  AND NOT EXISTS (SELECT 1 FROM pg_depend d
	                  WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
)
SELECT line FROM (
	SELECT format('relation %s %s', relname, relkind) AS line FROM rels
	UNION ALL
	SELECT format('column %s %s %s %s notnull=%s default=%s identity=%s generated=%s collation=%s',
		r.relname, lpad((row_number() OVER (PARTITION BY r.oid ORDER BY a.attnum))::text, 3, '0'), a.attname,
		format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(ad.adbin, ad.adrelid),
		a.attidentity, a.attgenerated, a.attcollation::regcollation)
	FROM rels r
	JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
	LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
	WHERE r.relkind IN ('r', 'p', 'v', 'm', 'f')
	UNION ALL
	SELECT format('constraint %s %s %s', r.relname, con.conname, pg_get_constraintdef(con.oid))
	FROM pg_constraint con JOIN rels r ON r.oid = con.conrelid
	UNION ALL
	SELECT format('index %s', pg_get_indexdef(i.indexrelid))
	FROM pg_index i JOIN rels r ON r.oid = i.indrelid
	UNION ALL
	SELECT format('trigger %s', pg_get_triggerdef(tg.oid))
	FROM pg_trigger tg JOIN rels r ON r.oid = tg.tgrelid
	WHERE NOT tg.tgisinternal
	UNION ALL
	SELECT format('sequence %s %s start=%s increment=%s min=%s max=%s cache=%s cycle=%s',
		r.relname, format_type(s.seqtypid, NULL), s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle)
	FROM pg_sequence s JOIN rels r ON r.oid = s.seqrelid
	UNION ALL
	SELECT format('owned %s by %s.%s %s', r.relname, owner.relname, a.attname, d.deptype)
	FROM rels r
	JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = r.oid AND d.deptype IN ('a', 'i')
	                AND d.refclassid = 'pg_class'::regclass AND d.refobjsubid > 0
	JOIN pg_class owner ON owner.oid = d.refobjid
	JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
	WHERE r.relkind = 'S'
	UNION ALL
	SELECT format('view %s %s', r.relname, pg_get_viewdef(r.oid))
	FROM rels r WHERE r.relkind IN ('v', 'm')
	UNION ALL
	SELECT format('function %s', pg_get_functiondef(p.oid))
	FROM pg_proc p
	JOIN pg_namespace n ON n.oid = p.pronamespace
	WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
	  AND NOT EXISTS (SELECT 1 FROM pg_depend d
	                  WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
	UNION ALL
	SELECT format('extension %s %s %s', e.extname, e.extversion, n.nspname)
	FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
	UNION ALL
	SELECT format('comment %s', obj_description(r.oid, 'pg_class')) FROM rels r
	WHERE obj_description(r.oid, 'pg_class') IS NOT NULL
) lines
ORDER BY line COLLATE "C"`

func TestBaselineAndTheFlywayHistoryDropAreTheMigrations(t *testing.T) {
	ms, err := database.LoadMigrations(Migrations, MigrationsDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 2 || ms[0].Version != 1 || ms[0].Name != baselineFile || ms[1].Version != 2 || ms[1].Name != dropFlywayFile {
		t.Fatalf("migrations = %+v, want %s and %s", ms, baselineFile, dropFlywayFile)
	}
	entries, err := Migrations.ReadDir(MigrationsDir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".down.sql") {
			t.Fatalf("%s: notes migrations have no down files; neither the baseline nor the Flyway history drop can be undone", e.Name())
		}
	}
}

func TestBaselineCreatesTheSnapshot(t *testing.T) {
	m := baselineCreate.FindSubmatch(readBaseline(t))
	if m == nil {
		t.Fatal("the baseline has no EXECUTE $schema$ block")
	}
	compare(t, "the baseline's create block", m[1], snapshotCreate(readSnapshot(t)))
}

func TestBaselinePinsTheFlywayHistory(t *testing.T) {
	pinned := pinnedHistory(t)
	if len(pinned) != FlywayBaseline {
		t.Fatalf("the baseline pins %d Flyway versions, FlywayBaseline is %d", len(pinned), FlywayBaseline)
	}
	for i, row := range pinned {
		if row.version != i+1 || !strings.HasPrefix(row.script, fmt.Sprintf("V%d__", i+1)) {
			t.Fatalf("pinned Flyway row %d is V%d %s, want V1..V%d in order", i, row.version, row.script, FlywayBaseline)
		}
	}
}

func TestBaselineCreatesTheFullSchemaOnAnEmptyDatabase(t *testing.T) {
	ctx := testContext(t)
	dsn := scratchDatabase(ctx, t)
	pool := migratorPool(ctx, t, dsn)

	if err := database.VerifyMigrations(ctx, pool, Migrations, MigrationsDir); err == nil {
		t.Fatal("verify mode accepted a database the baseline has not run on")
	}
	wantApplied(t, migrate(ctx, t, pool), 1, 2)
	conn := connect(ctx, t, dsn)

	reference := connect(ctx, t, scratchDatabase(ctx, t))
	if _, err := reference.Exec(ctx, string(readSnapshot(t))); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	compare(t, "the catalog the baseline built", catalog(ctx, t, conn), catalog(ctx, t, reference))
	if dump, ok := schemaDump(ctx, t, conn, dsn); ok {
		compare(t, "pg_dump of the database the baseline built", dump, readSnapshot(t))
	}

	wantApplied(t, migrate(ctx, t, pool))
	if err := database.VerifyMigrations(ctx, pool, Migrations, MigrationsDir); err != nil {
		t.Fatalf("verify mode after the baseline: %v", err)
	}
	wantRecorded(ctx, t, conn, 1, 2)
	if _, err := conn.Exec(ctx, seedRows); err != nil {
		t.Fatalf("the created schema does not take the seed rows: %v", err)
	}
}

func TestBaselineIsANoOpOnFlywayV17(t *testing.T) {
	for _, source := range flywaySources(t) {
		t.Run(source.name, func(t *testing.T) {
			ctx := testContext(t)
			dsn := source.build(ctx, t)
			conn := connect(ctx, t, dsn)
			if _, err := conn.Exec(ctx, seedRows); err != nil {
				t.Fatalf("seed: %v", err)
			}
			before := snapshotState(ctx, t, conn, dsn)
			pool := migratorPool(ctx, t, dsn)
			baseline := baselineOnly(t)

			wantApplied(t, migrateWith(ctx, t, pool, baseline), 1)
			before.equal(ctx, t, conn, dsn, "after the baseline")
			wantRecorded(ctx, t, conn, 1)

			wantApplied(t, migrateWith(ctx, t, pool, baseline))
			before.equal(ctx, t, conn, dsn, "after a second run")
			if err := database.VerifyMigrations(ctx, pool, baseline, MigrationsDir); err != nil {
				t.Fatalf("verify mode after the baseline: %v", err)
			}
		})
	}
}

func TestFlywayHistoryIsDroppedAndNothingElse(t *testing.T) {
	ctx := testContext(t)
	dsn := seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), seedRows)
	conn := connect(ctx, t, dsn)
	before := snapshotState(ctx, t, conn, dsn)
	before.data = withoutFlywayHistory(before.data)
	pool := migratorPool(ctx, t, dsn)

	wantApplied(t, migrate(ctx, t, pool), 1, 2)
	var history bool
	if err := conn.QueryRow(ctx, `SELECT to_regclass('flyway_schema_history') IS NOT NULL`).Scan(&history); err != nil {
		t.Fatal(err)
	}
	if history {
		t.Fatal("flyway_schema_history is still there")
	}
	before.equal(ctx, t, conn, dsn, "after the Flyway history drop")
	wantRecorded(ctx, t, conn, 1, 2)

	wantApplied(t, migrate(ctx, t, pool))
	before.equal(ctx, t, conn, dsn, "after a second run")
	if err := database.VerifyMigrations(ctx, pool, Migrations, MigrationsDir); err != nil {
		t.Fatalf("verify mode after the Flyway history drop: %v", err)
	}
}

func TestBaselineRefusesAnyOtherState(t *testing.T) {
	cases := []struct {
		name   string
		build  func(ctx context.Context, t *testing.T) string
		reason string
	}{
		{"Flyway V16", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, 16))
		}, "V17__attachment_client_upload_id.sql"},
		{"Flyway V18", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), `
				CREATE TABLE note_next (id bigint);
				INSERT INTO flyway_schema_history
					(installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
					VALUES (18, '18', 'next', 'SQL', 'V18__next.sql', 1, 'notes', 1, true);`)
		}, "V18__next.sql"},
		{"a failed V17", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline),
				`UPDATE flyway_schema_history SET success = false WHERE version = '17'`)
		}, "1 failed"},
		{"a failed V18 after V17", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), `
				INSERT INTO flyway_schema_history
					(installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
					VALUES (18, '18', 'next', 'SQL', 'V18__next.sql', 1, 'notes', 1, false);`)
		}, "1 failed"},
		{"V17 with another checksum", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline),
				`UPDATE flyway_schema_history SET checksum = checksum + 1 WHERE version = '5'`)
		}, "V5__sharing.sql"},
		{"a repeatable Flyway migration", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), `
				INSERT INTO flyway_schema_history
					(installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
					VALUES (18, NULL, 'views', 'SQL', 'R__views.sql', 1, 'notes', 1, true);`)
		}, "R__views.sql"},
		{"V17 with a table missing", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), `DROP TABLE note_stars`)
		}, "{note_stars} are missing"},
		{"the notes tables without Flyway history", func(ctx context.Context, t *testing.T) string {
			dsn := scratchDatabase(ctx, t)
			if _, err := connect(ctx, t, dsn).Exec(ctx, string(readSnapshot(t))); err != nil {
				t.Fatal(err)
			}
			return seeded(ctx, t, dsn)
		}, "no flyway_schema_history"},
		{"an unrelated table without Flyway history", func(ctx context.Context, t *testing.T) string {
			dsn := scratchDatabase(ctx, t)
			if _, err := connect(ctx, t, dsn).Exec(ctx, `CREATE TABLE keep (id bigint); INSERT INTO keep VALUES (1)`); err != nil {
				t.Fatal(err)
			}
			return dsn
		}, "{keep}"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			ctx := testContext(t)
			dsn := c.build(ctx, t)
			conn := connect(ctx, t, dsn)
			before := snapshotState(ctx, t, conn, dsn)

			applied, err := database.Migrate(ctx, migratorPool(ctx, t, dsn), Migrations, MigrationsDir)
			if err == nil {
				t.Fatalf("the baseline ran (applied %v), want a refusal", applied)
			}
			if !strings.Contains(err.Error(), "notes baseline:") || !strings.Contains(err.Error(), c.reason) {
				t.Fatalf("refusal = %v, want the notes baseline naming %q", err, c.reason)
			}
			before.equal(ctx, t, conn, dsn, "after the refusal")
			wantRecorded(ctx, t, conn)
		})
	}
}

func TestBaselineConcurrentMigratorsSerialise(t *testing.T) {
	cases := []struct {
		name  string
		build func(ctx context.Context, t *testing.T) string
	}{
		{"empty database", scratchDatabase},
		{"Flyway V17", func(ctx context.Context, t *testing.T) string {
			return seeded(ctx, t, rawFlywayDatabase(ctx, t, FlywayBaseline), seedRows)
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			ctx := testContext(t)
			dsn := c.build(ctx, t)
			conn := connect(ctx, t, dsn)
			pools := []*pgxpool.Pool{migratorPool(ctx, t, dsn), migratorPool(ctx, t, dsn)}

			var wg sync.WaitGroup
			start := make(chan struct{})
			results := make([][]int64, len(pools))
			errs := make([]error, len(pools))
			for i, pool := range pools {
				wg.Go(func() {
					<-start
					results[i], errs[i] = database.Migrate(ctx, pool, Migrations, MigrationsDir)
				})
			}
			close(start)
			wg.Wait()

			if err := errors.Join(errs...); err != nil {
				t.Fatalf("concurrent migrators: %v", err)
			}
			applied := append(append([]int64{}, results[0]...), results[1]...)
			slices.Sort(applied)
			if !slices.Equal(applied, []int64{1, 2}) {
				t.Fatalf("concurrent migrators applied %v and %v, want each migration exactly once", results[0], results[1])
			}
			wantRecorded(ctx, t, conn, 1, 2)

			reference := connect(ctx, t, scratchDatabase(ctx, t))
			if _, err := reference.Exec(ctx, string(readSnapshot(t))); err != nil {
				t.Fatal(err)
			}
			compare(t, "the catalog after concurrent migrators", catalog(ctx, t, conn), catalog(ctx, t, reference))
		})
	}
}

type flywaySource struct {
	name  string
	build func(ctx context.Context, t *testing.T) string
}

func flywaySources(t *testing.T) []flywaySource {
	t.Helper()
	return []flywaySource{{"schema.sql with Flyway's V1-V17 history", func(ctx context.Context, t *testing.T) string {
		return rawFlywayDatabase(ctx, t, FlywayBaseline)
	}}}
}

type flywayRow struct {
	version  int
	script   string
	checksum int32
}

func pinnedHistory(t *testing.T) []flywayRow {
	t.Helper()
	var out []flywayRow
	for _, m := range baselineHistory.FindAllSubmatch(readBaseline(t), -1) {
		version, err := strconv.Atoi(string(m[1]))
		if err != nil {
			t.Fatal(err)
		}
		checksum, err := strconv.ParseInt(string(m[3]), 10, 32)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, flywayRow{version: version, script: string(m[2]), checksum: int32(checksum)})
	}
	return out
}

func rawFlywayDatabase(ctx context.Context, t *testing.T, upTo int) string {
	t.Helper()
	dsn := scratchDatabase(ctx, t)
	conn := connect(ctx, t, dsn)
	if _, err := conn.Exec(ctx, string(readSnapshot(t))); err != nil {
		t.Fatalf("apply schema.sql: %v", err)
	}
	if _, err := conn.Exec(ctx, flywayHistoryTable); err != nil {
		t.Fatalf("create flyway_schema_history: %v", err)
	}
	for _, row := range pinnedHistory(t) {
		if row.version > upTo {
			break
		}
		description := strings.ReplaceAll(strings.TrimSuffix(row.script[strings.Index(row.script, "__")+2:], ".sql"), "_", " ")
		if _, err := conn.Exec(ctx, recordFlyway, row.version, strconv.Itoa(row.version), description, row.script, row.checksum, true); err != nil {
			t.Fatalf("record %s: %v", row.script, err)
		}
	}
	return dsn
}

func seeded(ctx context.Context, t *testing.T, dsn string, statements ...string) string {
	t.Helper()
	conn := connect(ctx, t, dsn)
	for _, s := range statements {
		if _, err := conn.Exec(ctx, s); err != nil {
			t.Fatalf("prepare: %v", err)
		}
	}
	return dsn
}

type dbState struct {
	catalog []byte
	data    []byte
	dump    []byte
}

func snapshotState(ctx context.Context, t *testing.T, conn *pgx.Conn, dsn string) dbState {
	t.Helper()
	dump, _ := schemaDump(ctx, t, conn, dsn)
	return dbState{catalog: catalog(ctx, t, conn), data: data(ctx, t, conn), dump: dump}
}

func (s dbState) equal(ctx context.Context, t *testing.T, conn *pgx.Conn, dsn, when string) {
	t.Helper()
	compare(t, "the catalog "+when, catalog(ctx, t, conn), s.catalog)
	compare(t, "the rows "+when, data(ctx, t, conn), s.data)
	if s.dump == nil {
		return
	}
	dump, ok := schemaDump(ctx, t, conn, dsn)
	if !ok {
		t.Fatal("pg_dump worked before the baseline and not after it")
	}
	compare(t, "pg_dump --schema-only "+when, dump, s.dump)
}

func catalog(ctx context.Context, t *testing.T, conn *pgx.Conn) []byte {
	t.Helper()
	rows, err := conn.Query(ctx, catalogQuery)
	if err != nil {
		t.Fatalf("read the catalog: %v", err)
	}
	lines, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatalf("read the catalog: %v", err)
	}
	return []byte(strings.Join(lines, "\n") + "\n")
}

func data(ctx context.Context, t *testing.T, conn *pgx.Conn) []byte {
	t.Helper()
	rows, err := conn.Query(ctx, `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> 'schema_migrations'
		ORDER BY c.relname COLLATE "C"`)
	if err != nil {
		t.Fatal(err)
	}
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	for _, table := range tables {
		var count int64
		var digest string
		err := conn.QueryRow(ctx, fmt.Sprintf(
			`SELECT count(*), coalesce(md5(string_agg(t::text, E'\n' ORDER BY t::text COLLATE "C")), '') FROM %s t`,
			pgx.Identifier{"public", table}.Sanitize())).Scan(&count, &digest)
		if err != nil {
			t.Fatalf("read %s: %v", table, err)
		}
		fmt.Fprintf(&out, "%s rows=%d md5=%s\n", table, count, digest)
	}
	return out.Bytes()
}

func schemaDump(ctx context.Context, t *testing.T, conn *pgx.Conn, dsn string) ([]byte, bool) {
	t.Helper()
	dump, reason := pgDump(ctx, t, conn, dsn, "--exclude-table=schema_migrations")
	if reason == "" {
		return dump, true
	}
	if os.Getenv("NOTES_PG_DUMP") != "" {
		t.Fatalf("NOTES_PG_DUMP is set, but %s", reason)
	}
	t.Logf("comparing catalogs without pg_dump: %s", reason)
	return nil, false
}

func migratorPool(ctx context.Context, t *testing.T, dsn string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func migrate(ctx context.Context, t *testing.T, pool *pgxpool.Pool) []int64 {
	t.Helper()
	return migrateWith(ctx, t, pool, Migrations)
}

func baselineOnly(t *testing.T) fs.FS {
	t.Helper()
	return fstest.MapFS{MigrationsDir + "/" + baselineFile: {Data: readBaseline(t)}}
}

func withoutFlywayHistory(data []byte) []byte {
	var out []byte
	for line := range bytes.Lines(data) {
		if !bytes.HasPrefix(line, []byte("flyway_schema_history ")) {
			out = append(out, line...)
		}
	}
	return out
}

func migrateWith(ctx context.Context, t *testing.T, pool *pgxpool.Pool, fsys fs.FS) []int64 {
	t.Helper()
	applied, err := database.Migrate(ctx, pool, fsys, MigrationsDir)
	if err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return applied
}

func wantApplied(t *testing.T, got []int64, want ...int64) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Fatalf("migrations applied = %v, want %v", got, want)
	}
}

func wantRecorded(ctx context.Context, t *testing.T, conn *pgx.Conn, want ...int64) {
	t.Helper()
	rows, err := conn.Query(ctx, `SELECT version FROM schema_migrations WHERE NOT dirty AND checksum IS NOT NULL ORDER BY version`)
	if err != nil {
		var exists bool
		if len(want) == 0 && conn.QueryRow(ctx, `SELECT to_regclass('schema_migrations') IS NOT NULL`).Scan(&exists) == nil && !exists {
			return
		}
		t.Fatalf("read schema_migrations: %v", err)
	}
	got, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, want) {
		t.Fatalf("schema_migrations = %v, want %v", got, want)
	}
}

func readBaseline(t *testing.T) []byte {
	t.Helper()
	body, err := Migrations.ReadFile(MigrationsDir + "/" + baselineFile)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func snapshotCreate(snapshot []byte) []byte {
	body := snapshotSession.ReplaceAll(snapshot, nil)
	body = blankRuns.ReplaceAll(body, []byte("\n\n"))
	return append(bytes.Trim(body, "\n"), '\n')
}
