-- name: AllocateMemberEventRevision :one
INSERT INTO family_member_event_revisions (user_id, revision)
VALUES ($1, 1)
ON CONFLICT (user_id) DO UPDATE
SET revision = family_member_event_revisions.revision + 1
RETURNING revision;

-- name: GetMemberEventRevision :one
SELECT COALESCE((
    SELECT revision
    FROM family_member_event_revisions
    WHERE user_id = $1
), 0)::BIGINT AS revision;

-- name: InsertFamilyOutboxEvent :exec
INSERT INTO family_event_outbox (id, subject, payload, member_user_id, revision, trace_parent)
VALUES ($1, $2, $3, sqlc.narg(member_user_id), sqlc.narg(revision), sqlc.narg(trace_parent));

-- name: ClaimFamilyOutboxEvents :many
WITH next_events AS (
    SELECT candidate.id
    FROM family_event_outbox AS candidate
    WHERE candidate.published_at IS NULL
      AND candidate.available_at <= NOW()
      AND (candidate.lease_until IS NULL OR candidate.lease_until <= NOW())
      AND (
          candidate.member_user_id IS NULL
          OR NOT EXISTS (
              SELECT 1
              FROM family_event_outbox AS earlier
              WHERE earlier.member_user_id = candidate.member_user_id
                AND earlier.published_at IS NULL
                AND earlier.revision < candidate.revision
          )
      )
    ORDER BY candidate.created_at, candidate.id
    FOR UPDATE SKIP LOCKED
    LIMIT $1
)
UPDATE family_event_outbox AS outbox
SET lease_until = NOW() + sqlc.arg(lease_for)::interval
FROM next_events
WHERE outbox.id = next_events.id
RETURNING outbox.*;

-- name: MarkFamilyOutboxPublished :execrows
UPDATE family_event_outbox
SET published_at = NOW(), lease_until = NULL, last_error = NULL
WHERE id = $1 AND published_at IS NULL;

-- name: DeadLetterFamilyOutbox :execrows
UPDATE family_event_outbox
SET attempts = attempts + 1,
    published_at = NOW(),
    lease_until = NULL,
    last_error = $2
WHERE id = $1 AND published_at IS NULL;

-- name: RecordFamilyOutboxFailure :execrows
UPDATE family_event_outbox
SET attempts = attempts + 1,
    last_error = $2,
    available_at = NOW() + sqlc.arg(retry_after)::interval,
    lease_until = NULL
WHERE id = $1 AND published_at IS NULL;

-- name: OldestUnpublishedFamilyOutboxAge :one
SELECT COALESCE(EXTRACT(EPOCH FROM NOW() - MIN(created_at)), 0)::double precision AS seconds
FROM family_event_outbox
WHERE published_at IS NULL;
