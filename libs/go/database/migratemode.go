package database

import (
	"context"
	"fmt"
	"io/fs"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MigrationLockTimeout = 2 * time.Minute

const (
	migrationLockKey  int64 = 0x666d5f6d696772
	migrationLockPoll       = 200 * time.Millisecond
	unlockTimeout           = 5 * time.Second
)

type MigrationMode string

const (
	MigrationApply  MigrationMode = "apply"
	MigrationVerify MigrationMode = "verify"
)

func ParseMigrationMode(value string) (MigrationMode, error) {
	switch MigrationMode(value) {
	case "", MigrationApply:
		return MigrationApply, nil
	case MigrationVerify:
		return MigrationVerify, nil
	default:
		return "", fmt.Errorf("database: migrate mode %q is neither %q nor %q", value, MigrationApply, MigrationVerify)
	}
}

func RunMigrations(
	ctx context.Context, pool *pgxpool.Pool, mode MigrationMode, forceApply bool, fsys fs.FS, dir string,
) ([]int64, error) {
	if mode == MigrationVerify && !forceApply {
		return nil, VerifyMigrations(ctx, pool, fsys, dir)
	}
	return Migrate(ctx, pool, fsys, dir)
}

func VerifyMigrations(ctx context.Context, pool *pgxpool.Pool, fsys fs.FS, dir string) error {
	migrations, err := LoadMigrations(fsys, dir)
	if err != nil {
		return err
	}
	applied, err := appliedVersions(ctx, pool)
	if err != nil {
		return err
	}
	_, ahead, err := CheckApplied(applied, migrations)
	if err != nil {
		return err
	}
	var pending []int64
	for _, m := range migrations {
		if _, ok := applied[m.Version]; !ok {
			pending = append(pending, m.Version)
		}
	}
	if len(pending) > 0 {
		return fmt.Errorf("database: migrations %v are not applied; run the server with -migrate first", pending)
	}
	if len(ahead) > 0 {
		slog.Default().WarnContext(ctx, "database has migrations newer than this build; booting on the assumption of a rollback",
			slog.Any("versions", ahead))
	}
	return nil
}

func lockMigrations(ctx context.Context, conn *pgx.Conn, timeout time.Duration) error {
	waitCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	ticker := time.NewTicker(migrationLockPoll)
	defer ticker.Stop()
	for {
		var locked bool
		if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, migrationLockKey).Scan(&locked); err != nil {
			return fmt.Errorf("database: lock migrations: %w", err)
		}
		if locked {
			return nil
		}
		select {
		case <-waitCtx.Done():
			return fmt.Errorf("database: another migration held the lock for %s: %w", timeout, waitCtx.Err())
		case <-ticker.C:
		}
	}
}

func unlockMigrations(ctx context.Context, conn *pgx.Conn) {
	unlockCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), unlockTimeout)
	defer cancel()
	if _, err := conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, migrationLockKey); err != nil {
		slog.Default().WarnContext(ctx, "release migration lock failed, closing the connection",
			slog.String("error", err.Error()))
		_ = conn.Close(unlockCtx)
	}
}
