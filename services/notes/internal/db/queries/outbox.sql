-- name: InsertNoteEvent :exec
INSERT INTO note_event_outbox (id, subject, payload)
VALUES (sqlc.arg(id), sqlc.arg(subject), sqlc.arg(payload));

-- name: ClaimNoteEvents :many
SELECT id, subject, payload, attempts
FROM note_event_outbox
WHERE published_at IS NULL AND available_at <= now()
ORDER BY created_at, id
LIMIT sqlc.arg(batch)
FOR UPDATE SKIP LOCKED;

-- name: MarkNoteEventPublished :exec
UPDATE note_event_outbox
SET published_at = now(), last_error = NULL
WHERE id = sqlc.arg(id);

-- name: RecordNoteEventFailure :exec
UPDATE note_event_outbox
SET attempts = attempts + 1,
    last_error = sqlc.narg(last_error),
    available_at = now() + make_interval(secs => sqlc.arg(delay_seconds)::double precision)
WHERE id = sqlc.arg(id);

-- name: OldestUnpublishedNoteEventAge :one
SELECT COALESCE(EXTRACT(EPOCH FROM now() - MIN(created_at)), 0)::double precision AS seconds
FROM note_event_outbox
WHERE published_at IS NULL;
