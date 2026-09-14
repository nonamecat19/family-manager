package store

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nnc/family-manager/libs/go/database"
	"github.com/nnc/family-manager/services/capture/db"
	dbfs "github.com/nnc/family-manager/services/capture/internal/db"
)

func pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("CAPTURE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("CAPTURE_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	p, err := database.Connect(ctx, database.Config{URL: url})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	if _, err := database.Migrate(ctx, p, dbfs.Migrations, dbfs.MigrationsDir); err != nil {
		t.Fatal(err)
	}
	return p
}

func uuid(t *testing.T) pgtype.UUID {
	t.Helper()
	var u pgtype.UUID
	if _, err := rand.Read(u.Bytes[:]); err != nil {
		t.Fatal(err)
	}
	u.Valid = true
	return u
}

func TestInTxCommitsAndRollsBack(t *testing.T) {
	p := pool(t)
	st := New(p)
	ctx := context.Background()
	fam := uuid(t)
	user := uuid(t)
	if _, err := p.Exec(ctx, "INSERT INTO capture_memberships (family_id, user_id) VALUES ($1, $2)", fam, user); err != nil {
		t.Fatal(err)
	}

	params := db.InsertCapturedNotificationParams{
		ID:              uuid(t),
		FamilyID:        fam,
		UserID:          user,
		DeviceID:        "tx-test-device",
		NotificationKey: "tx-test-key",
		PackageName:     "com.example.test",
		TitleSealed:     []byte("sealed-title"),
		TextSealed:      []byte("sealed-text"),
		PostedAt:        pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true},
	}
	t.Cleanup(func() {
		_, _ = p.Exec(ctx, "DELETE FROM captured_notifications WHERE family_id = $1 AND user_id = $2 AND device_id = $3 AND notification_key = $4", fam, user, params.DeviceID, params.NotificationKey)
	})
	boom := errors.New("transaction failed")
	err := st.InTx(ctx, func(q db.Querier) error {
		if _, err := q.InsertCapturedNotification(ctx, params); err != nil {
			return err
		}
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("err = %v", err)
	}
	count, err := st.Queries().CountCapturedNotifications(ctx, db.CountCapturedNotificationsParams{FamilyID: fam, UserID: user})
	if err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("a failed transaction must roll back, found %d rows", count)
	}

	if err := st.InTx(ctx, func(q db.Querier) error {
		_, err := q.InsertCapturedNotification(ctx, params)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	count, err = st.Queries().CountCapturedNotifications(ctx, db.CountCapturedNotificationsParams{FamilyID: fam, UserID: user})
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("committed rows = %d", count)
	}
}
