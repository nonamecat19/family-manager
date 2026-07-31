package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAnalyzeMigrationSQL(t *testing.T) {
	for _, tc := range []struct {
		name, sql string
		unsafe    bool
	}{
		{"nullable", "ALTER TABLE things ADD COLUMN label TEXT;", false},
		{"required", "ALTER TABLE things ADD COLUMN label TEXT NOT NULL;", true},
		{"required at end", "ALTER TABLE things ADD COLUMN label TEXT NOT NULL", true},
		{"default after", "ALTER TABLE things ADD COLUMN label TEXT NOT NULL DEFAULT '';", false},
		{"default before", "ALTER TABLE things ADD COLUMN label TEXT DEFAULT '' NOT NULL;", false},
		{"other column default", "ALTER TABLE things ADD COLUMN label TEXT NOT NULL, ADD COLUMN other TEXT DEFAULT '';", true},
		{"drop", "DROP TABLE things;", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "migration.sql")
			if err := os.WriteFile(path, []byte(tc.sql), 0600); err != nil {
				t.Fatal(err)
			}
			unsafe := false
			for _, check := range analyzeMigrationSQL(path) {
				if !check.Safe {
					unsafe = true
				}
			}
			if unsafe != tc.unsafe {
				t.Fatalf("unsafe = %v, want %v", unsafe, tc.unsafe)
			}
		})
	}
}

func writeMigration(t *testing.T, services, relative, body string) {
	t.Helper()
	path := filepath.Join(services, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestExtractMigrationsChecksumsGoAndFlywayFiles(t *testing.T) {
	services := t.TempDir()
	writeMigration(t, services, "go/internal/db/migrations/000001_init.up.sql", "SELECT 1;\r\n")
	writeMigration(t, services, "go/internal/db/migrations/000001_init.down.sql", "SELECT 2;")
	writeMigration(t, services, "java/src/main/resources/db/migration/V2__more.sql", "SELECT 1;\n")
	writeMigration(t, services, "java/build/resources/main/db/migration/V2__more.sql", "SELECT 1;\n")
	writeMigration(t, services, "go/internal/db/queries/things.sql", "SELECT 3;")

	got := map[string]string{}
	for _, m := range extractMigrations(services) {
		got[m.Service+"/"+m.Version] = m.Checksum
	}
	const selectOne = "b4e0497804e46e0a0b0b8c31975b062152d551bac49c3c2e80932567b4085dcd"
	if len(got) != 2 || got["go/000001"] != selectOne || got["java/2"] != selectOne {
		t.Fatalf("migrations = %v", got)
	}
}

func TestAnalyzeUnreadableMigrationRequiresReview(t *testing.T) {
	checks := analyzeMigrationSQL(filepath.Join(t.TempDir(), "missing.sql"))
	if len(checks) == 0 || checks[0].Safe {
		t.Fatalf("unreadable migration accepted: %+v", checks)
	}
}

func TestCompareMigrationsResolvesServiceRelativePaths(t *testing.T) {
	root := t.TempDir()
	relative := filepath.Join("example", "internal", "db", "migrations", "000001_init.up.sql")
	path := filepath.Join(root, "services", relative)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("CREATE TABLE things (id INT);"), 0600); err != nil {
		t.Fatal(err)
	}
	migrations := []MigrationInfo{{Service: "example", Version: "000001", UpFile: relative}}
	if checks := compareMigrations(root, migrations, nil); len(checks) != 0 {
		t.Fatalf("safe migration rejected: %+v", checks)
	}
	if err := os.WriteFile(path, []byte("DROP TABLE things;"), 0600); err != nil {
		t.Fatal(err)
	}
	checks := compareMigrations(root, migrations, nil)
	if len(checks) != 1 || checks[0].Service != "example" || checks[0].Safe {
		t.Fatalf("unsafe migration not attributed: %+v", checks)
	}
}
