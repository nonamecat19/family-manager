package pgtest

import (
	"context"
	"crypto/rand"
	"io/fs"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database"
)

const RequireEnv = "REQUIRE_INTEGRATION"

func URL(t testing.TB, envVar string) string {
	t.Helper()
	url := os.Getenv(envVar)
	if url == "" {
		if os.Getenv(RequireEnv) != "" {
			t.Fatal(envVar + " not set")
		}
		t.Skip(envVar + " not set")
	}
	return url
}

func Pool(t testing.TB, envVar string, migrations fs.FS, dir string) *pgxpool.Pool {
	t.Helper()
	url := URL(t, envVar)
	ctx := context.Background()
	pool, err := database.Connect(ctx, database.Config{URL: url})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if migrations != nil {
		if _, err := database.Migrate(ctx, pool, migrations, dir); err != nil {
			t.Fatal(err)
		}
	}
	return pool
}

func UUID(t testing.TB) pgtype.UUID {
	t.Helper()
	var u pgtype.UUID
	if _, err := rand.Read(u.Bytes[:]); err != nil {
		t.Fatal(err)
	}
	u.Valid = true
	return u
}
