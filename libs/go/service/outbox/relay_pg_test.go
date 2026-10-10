package outbox

import (
	"context"
	"errors"
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"

	"github.com/nnc/family-manager/libs/go/database/pgconv"
	"github.com/nnc/family-manager/libs/go/database/pgtest"
	"github.com/nnc/family-manager/libs/go/events"
	familyv1 "github.com/nnc/family-manager/sdk/go/family/v1"
)

const testDatabaseEnv = "SERVICE_TEST_DATABASE_URL"

const schema = `
CREATE TABLE IF NOT EXISTS outbox_test_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sequence_id BIGSERIAL NOT NULL,
    family_id UUID NOT NULL,
    subject TEXT NOT NULL,
    payload BYTEA NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ,
    last_error TEXT NOT NULL DEFAULT '',
    trace_parent TEXT
);`

type pgTx struct {
	pool    *pgxpool.Pool
	family  pgtype.UUID
	markErr error
}

type pgView struct {
	tx      pgx.Tx
	family  pgtype.UUID
	markErr error
}

func (p *pgTx) InTx(ctx context.Context, fn func(Store) error) error {
	return pgx.BeginFunc(ctx, p.pool, func(tx pgx.Tx) error {
		return fn(&pgView{tx: tx, family: p.family, markErr: p.markErr})
	})
}

func (v *pgView) Claim(ctx context.Context, _ int, _ time.Duration) ([]Row, error) {
	var r Row
	var id pgtype.UUID
	var attempts int32
	err := v.tx.QueryRow(ctx, `
SELECT id, subject, payload, attempts, trace_parent
FROM outbox_test_events current
WHERE published_at IS NULL AND available_at <= NOW() AND family_id = $1
  AND NOT EXISTS (
      SELECT 1 FROM outbox_test_events earlier
      WHERE earlier.family_id = current.family_id AND earlier.published_at IS NULL
        AND earlier.sequence_id < current.sequence_id)
ORDER BY sequence_id
FOR UPDATE SKIP LOCKED
LIMIT 1`, v.family).Scan(&id, &r.Subject, &r.Payload, &attempts, &r.TraceParent)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("claim recipe event: %w", err)
	}
	r.ID, r.Attempts = pgconv.UUIDString(id), int64(attempts)
	return []Row{r}, nil
}

func (v *pgView) MarkPublished(ctx context.Context, id string) error {
	if _, err := v.tx.Exec(ctx, `UPDATE outbox_test_events SET published_at = NOW(), last_error = '' WHERE id = $1 AND published_at IS NULL`, id); err != nil {
		return fmt.Errorf("mark recipe event published: %w", err)
	}
	if v.markErr != nil {
		return fmt.Errorf("mark recipe event published: %w", v.markErr)
	}
	return nil
}

func (v *pgView) RecordFailure(ctx context.Context, id string, cause error, _ time.Duration) error {
	_, err := v.tx.Exec(ctx, `
UPDATE outbox_test_events
SET attempts = attempts + 1,
    available_at = NOW() + LEAST(INTERVAL '1 hour', INTERVAL '1 second' * power(2, LEAST(attempts, 12))),
    last_error = $2
WHERE id = $1 AND published_at IS NULL`, id, cause.Error())
	if err != nil {
		return fmt.Errorf("record recipe event failure after %w: %w", cause, err)
	}
	return nil
}

func (v *pgView) DeadLetter(ctx context.Context, id string, lastError string) error {
	if _, err := v.tx.Exec(ctx, `UPDATE outbox_test_events SET attempts = attempts + 1, published_at = NOW(), last_error = $2
WHERE id = $1 AND published_at IS NULL`, id, lastError); err != nil {
		return fmt.Errorf("dead-letter recipe event: %w", err)
	}
	return nil
}

type pgState struct {
	attempts  int
	published bool
	lastError string
	delay     float64
}

func state(ctx context.Context, t *testing.T, pool *pgxpool.Pool, id string) pgState {
	t.Helper()
	var s pgState
	if err := pool.QueryRow(ctx, `
SELECT attempts, published_at IS NOT NULL, last_error, EXTRACT(EPOCH FROM available_at - NOW())::float8
FROM outbox_test_events WHERE id = $1`, id).Scan(&s.attempts, &s.published, &s.lastError, &s.delay); err != nil {
		t.Fatal(err)
	}
	return s
}

func enqueue(ctx context.Context, t *testing.T, pool *pgxpool.Pool, family pgtype.UUID, subject events.Subject, payload []byte, traceParent *string) string {
	t.Helper()
	var id pgtype.UUID
	if err := pool.QueryRow(ctx, `
INSERT INTO outbox_test_events (family_id, subject, payload, trace_parent) VALUES ($1, $2, $3, $4) RETURNING id`,
		family, string(subject), payload, traceParent).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return pgconv.UUIDString(id)
}

func TestTxRelayAgainstPostgres(t *testing.T) {
	pool := pgtest.Pool(t, testDatabaseEnv, nil, "")
	ctx := context.Background()
	if _, err := pool.Exec(ctx, schema); err != nil {
		t.Fatal(err)
	}
	invited, err := proto.Marshal(&familyv1.MemberInvitedEvent{InvitationId: "inv"})
	if err != nil {
		t.Fatal(err)
	}

	t.Run("sql retry ladder", func(t *testing.T) {
		store := &pgTx{pool: pool, family: pgtest.UUID(t)}
		id := enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberInvited, invited, nil)
		r := recipesRelay(store, &publisher{err: errors.New("nats down")}, "test_pg_ladder", nil)
		for attempt := range 14 {
			if _, err := pool.Exec(ctx, `UPDATE outbox_test_events SET available_at = NOW() WHERE id = $1`, id); err != nil {
				t.Fatal(err)
			}
			worked, err := r.ProcessOne(ctx)
			if !worked || err != nil {
				t.Fatalf("attempt %d: %v %v", attempt, worked, err)
			}
			s := state(ctx, t, pool, id)
			want := math.Min(3600, math.Pow(2, math.Min(float64(attempt), 12)))
			if s.attempts != attempt+1 || s.published || s.lastError != "nats down" || math.Abs(s.delay-want) > 2 {
				t.Fatalf("attempt %d: %+v, want a delay of %v s", attempt, s, want)
			}
		}
	})

	t.Run("publishes with the row id and trace parent, in order", func(t *testing.T) {
		store := &pgTx{pool: pool, family: pgtest.UUID(t)}
		tp := traceParent
		first := enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberInvited, invited, &tp)
		second := enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberInvited, invited, nil)
		pub := &publisher{}
		if err := recipesRelay(store, pub, "test_pg_order", nil).Drain(ctx); err != nil {
			t.Fatal(err)
		}
		if len(pub.got) != 2 || pub.got[0].id != first || pub.got[0].traceParent != traceParent || pub.got[1].id != second {
			t.Fatalf("published %+v", pub.got)
		}
		if !state(ctx, t, pool, first).published || !state(ctx, t, pool, second).published {
			t.Fatal("rows not marked")
		}
	})

	t.Run("ack failure rolls the row back to pending", func(t *testing.T) {
		store := &pgTx{pool: pool, family: pgtest.UUID(t), markErr: errors.New("injected")}
		id := enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberInvited, invited, nil)
		worked, err := recipesRelay(store, &publisher{}, "test_pg_ack", nil).ProcessOne(ctx)
		if !worked || err == nil || err.Error() != "mark recipe event published: injected" {
			t.Fatalf("ProcessOne = %v, %v", worked, err)
		}
		if s := state(ctx, t, pool, id); s.published || s.attempts != 0 {
			t.Fatalf("row = %+v", s)
		}
	})

	t.Run("dead-letters at the threshold", func(t *testing.T) {
		store := &pgTx{pool: pool, family: pgtest.UUID(t)}
		id := enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberJoined, []byte{0xff, 0xff}, nil)
		r := recipesRelay(store, &publisher{}, "test_pg_dead", nil)
		for range DefaultMaxPoisonAttempts {
			if _, err := pool.Exec(ctx, `UPDATE outbox_test_events SET available_at = NOW() WHERE id = $1`, id); err != nil {
				t.Fatal(err)
			}
			if _, err := r.ProcessOne(ctx); err != nil {
				t.Fatal(err)
			}
		}
		s := state(ctx, t, pool, id)
		if !s.published || s.attempts != DefaultMaxPoisonAttempts || s.lastError[:len("dead-lettered: ")] != "dead-lettered: " {
			t.Fatalf("row = %+v", s)
		}
	})

	t.Run("canceled drain fails", func(t *testing.T) {
		store := &pgTx{pool: pool, family: pgtest.UUID(t)}
		enqueue(ctx, t, pool, store.family, events.SubjectFamilyMemberInvited, invited, nil)
		canceled, cancel := context.WithCancel(ctx)
		cancel()
		if err := recipesRelay(store, &publisher{}, "test_pg_cancel", nil).Drain(canceled); !errors.Is(err, context.Canceled) {
			t.Fatalf("Drain = %v", err)
		}
	})
}
