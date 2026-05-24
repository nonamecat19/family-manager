-- name: ListMembers :many
SELECT * FROM finance_members
WHERE family_id = $1
  AND (sqlc.arg('include_pending')::bool OR status = 'active')
ORDER BY joined_at, user_id;

-- name: GetMember :one
SELECT * FROM finance_members
WHERE family_id = $1 AND user_id = $2;

-- name: UpsertMember :one
INSERT INTO finance_members (family_id, user_id, display_name, initial, avatar_color_step,
    role, status, email, joined_at)
SELECT $1, $2, $3, $4, $5, $6, $7, $8, NOW()
WHERE NOT EXISTS (
    SELECT 1 FROM finance_member_revisions r
    WHERE r.family_id = $1 AND r.user_id = $2 AND r.removed
      AND r.revision > sqlc.arg(membership_generation)::bigint
)
ON CONFLICT (family_id, user_id) DO UPDATE
SET display_name = EXCLUDED.display_name,
    initial = EXCLUDED.initial,
    avatar_color_step = EXCLUDED.avatar_color_step,
    role = EXCLUDED.role,
    status = EXCLUDED.status,
    email = EXCLUDED.email
RETURNING *;

-- name: DeleteMember :execrows
DELETE FROM finance_members
WHERE family_id = $1 AND user_id = $2;

-- name: ApplyMemberJoined :execrows
WITH applied AS (
    INSERT INTO finance_member_revisions (family_id, user_id, revision, removed)
    VALUES (sqlc.arg(family_id), sqlc.arg(user_id), sqlc.arg(revision), FALSE)
    ON CONFLICT (family_id, user_id) DO UPDATE
    SET revision = EXCLUDED.revision,
        removed = FALSE,
        applied_at = NOW()
    WHERE finance_member_revisions.revision < EXCLUDED.revision
    RETURNING family_id, user_id
), member_count AS (
    SELECT COUNT(*)::INT AS count
    FROM finance_members
    WHERE family_id = sqlc.arg(family_id) AND status = 'active'
)
INSERT INTO finance_members (family_id, user_id, avatar_color_step, role, status)
SELECT applied.family_id, applied.user_id, member_count.count % 8, sqlc.arg(role), 'active'
FROM applied CROSS JOIN member_count
ON CONFLICT (family_id, user_id) DO UPDATE
SET role = EXCLUDED.role,
    status = EXCLUDED.status;

-- name: ApplyMemberRemoved :execrows
WITH applied AS (
    INSERT INTO finance_member_revisions (family_id, user_id, revision, removed)
    VALUES (sqlc.arg(family_id), sqlc.arg(user_id), sqlc.arg(revision), TRUE)
    ON CONFLICT (family_id, user_id) DO UPDATE
    SET revision = EXCLUDED.revision,
        removed = TRUE,
        applied_at = NOW()
    WHERE finance_member_revisions.revision < EXCLUDED.revision
    RETURNING family_id, user_id
)
DELETE FROM finance_members AS members
USING applied
WHERE members.family_id = applied.family_id AND members.user_id = applied.user_id;

-- name: CountMembers :one
SELECT COUNT(*) FROM finance_members
WHERE family_id = $1 AND status = 'active';

-- name: FillMemberIdentity :exec
UPDATE finance_members
SET display_name = CASE WHEN display_name = '' THEN sqlc.arg(display_name)::text ELSE display_name END,
    initial = CASE WHEN display_name = '' THEN sqlc.arg(initial)::text ELSE initial END,
    email = CASE WHEN email = '' THEN sqlc.arg(email)::text ELSE email END
WHERE family_id = sqlc.arg(family_id) AND user_id = sqlc.arg(user_id);

-- name: GetMemberRevision :one
SELECT revision, removed FROM finance_member_revisions
WHERE family_id = $1 AND user_id = $2;

-- name: LockMember :exec
SELECT pg_advisory_xact_lock(hashtextextended(
    'finance_member:' || sqlc.arg(family_id)::uuid::text || ':' || sqlc.arg(user_id)::uuid::text, 0));
