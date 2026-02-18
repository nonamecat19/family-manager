-- name: EnqueueFinanceEvent :one
WITH next_sequence AS (
    INSERT INTO finance_event_outbox_sequences (family_id, sequence_id)
    VALUES ($1, 1)
    ON CONFLICT (family_id) DO UPDATE
    SET sequence_id = finance_event_outbox_sequences.sequence_id + 1
    RETURNING sequence_id
)
INSERT INTO finance_event_outbox (family_id, sequence_id, subject, payload, trace_parent)
SELECT $1, next_sequence.sequence_id, $2, $3, sqlc.narg(trace_parent)
FROM next_sequence
RETURNING id;

-- name: ClaimFinanceOutboxEvents :many
WITH next_events AS (
    SELECT candidate.id
    FROM finance_event_outbox AS candidate
    WHERE candidate.published_at IS NULL
      AND candidate.available_at <= NOW()
      AND (candidate.lease_until IS NULL OR candidate.lease_until <= NOW())
      AND NOT EXISTS (
          SELECT 1
          FROM finance_event_outbox AS earlier
          WHERE earlier.family_id = candidate.family_id
            AND earlier.published_at IS NULL
            AND earlier.sequence_id < candidate.sequence_id
      )
    ORDER BY candidate.sequence_id
    FOR UPDATE SKIP LOCKED
    LIMIT $1
)
UPDATE finance_event_outbox AS outbox
SET lease_until = NOW() + sqlc.arg(lease_for)::interval
FROM next_events
WHERE outbox.id = next_events.id
RETURNING outbox.*;

-- name: MarkFinanceOutboxPublished :execrows
UPDATE finance_event_outbox
SET published_at = NOW(), lease_until = NULL, last_error = ''
WHERE id = $1 AND published_at IS NULL;

-- name: DeadLetterFinanceOutbox :execrows
UPDATE finance_event_outbox
SET attempts = attempts + 1,
    published_at = NOW(),
    lease_until = NULL,
    last_error = $2
WHERE id = $1 AND published_at IS NULL;

-- name: RecordFinanceOutboxFailure :execrows
UPDATE finance_event_outbox
SET attempts = attempts + 1,
    available_at = NOW() + sqlc.arg(retry_after)::interval,
    lease_until = NULL,
    last_error = $2
WHERE id = $1 AND published_at IS NULL;

-- name: OldestUnpublishedFinanceOutboxAge :one
SELECT COALESCE(EXTRACT(EPOCH FROM NOW() - MIN(created_at)), 0)::double precision AS seconds
FROM finance_event_outbox
WHERE published_at IS NULL;
