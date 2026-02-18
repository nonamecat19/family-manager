-- name: LockRecipeEventFamily :exec
SELECT pg_advisory_xact_lock(hashtextextended(@family_id::text, 0));

-- name: EnqueueRecipeEvent :one
INSERT INTO recipe_event_outbox (family_id, subject, payload, trace_parent)
VALUES ($1, $2, $3, sqlc.narg(trace_parent))
RETURNING id;

-- name: ClaimRecipeEvent :one
SELECT id, family_id, subject, payload, attempts, trace_parent
FROM recipe_event_outbox current
WHERE published_at IS NULL
  AND available_at <= NOW()
  AND NOT EXISTS (
      SELECT 1 FROM recipe_event_outbox earlier
      WHERE earlier.family_id = current.family_id
        AND earlier.published_at IS NULL
        AND earlier.sequence_id < current.sequence_id
  )
ORDER BY sequence_id
FOR UPDATE SKIP LOCKED
LIMIT 1;

-- name: MarkRecipeEventPublished :exec
UPDATE recipe_event_outbox
SET published_at = NOW(), last_error = ''
WHERE id = $1 AND published_at IS NULL;

-- name: DeadLetterRecipeEvent :exec
UPDATE recipe_event_outbox
SET attempts = attempts + 1,
    published_at = NOW(),
    last_error = $2
WHERE id = $1 AND published_at IS NULL;

-- name: RecordRecipeEventFailure :exec
UPDATE recipe_event_outbox
SET attempts = attempts + 1,
    available_at = NOW() + LEAST(INTERVAL '1 hour', INTERVAL '1 second' * power(2, LEAST(attempts, 12))),
    last_error = $2
WHERE id = $1 AND published_at IS NULL;

-- name: OldestUnpublishedRecipeEventAge :one
SELECT COALESCE(EXTRACT(EPOCH FROM NOW() - MIN(created_at)), 0)::double precision AS seconds
FROM recipe_event_outbox
WHERE published_at IS NULL;
