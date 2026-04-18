-- name: TouchKnownMember :exec
INSERT INTO known_members (family_id, user_id, email, membership_generation)
VALUES ($1, $2, $3, $4)
ON CONFLICT (family_id, user_id) DO UPDATE
SET email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE known_members.email END,
    membership_generation = EXCLUDED.membership_generation,
    seen_at = NOW();

-- name: UpsertKnownMember :exec
INSERT INTO known_members (family_id, user_id, display_name, email, membership_generation)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (family_id, user_id) DO UPDATE
SET display_name = EXCLUDED.display_name, email = EXCLUDED.email, membership_generation = EXCLUDED.membership_generation, seen_at = NOW();

-- name: DeleteKnownMembersExcept :exec
DELETE FROM known_members
WHERE family_id = $1 AND cardinality(COALESCE(sqlc.arg(keep)::uuid[], '{}')) > 0
  AND membership_generation = 0
  AND NOT (user_id = ANY(sqlc.arg(keep)::uuid[]));

-- name: DeleteKnownMember :exec
DELETE FROM known_members
WHERE family_id = $1 AND user_id = $2;

-- name: ListKnownMembers :many
SELECT * FROM known_members
WHERE family_id = $1
ORDER BY user_id;

-- name: DeleteTaskAssigneesForUser :exec
DELETE FROM task_assignees
WHERE family_id = $1 AND user_id = $2;

-- name: EnsureMembershipState :exec
INSERT INTO membership_states (family_id, user_id)
VALUES ($1, $2)
ON CONFLICT (family_id, user_id) DO NOTHING;

-- name: GetMembershipStateForUpdate :one
SELECT * FROM membership_states
WHERE family_id = $1 AND user_id = $2
FOR UPDATE;

-- name: UpdateMembershipState :exec
UPDATE membership_states
SET revision = $3, generation = $4, active = $5, updated_at = NOW()
WHERE family_id = $1 AND user_id = $2;

-- name: DeleteKnownMemberGeneration :exec
DELETE FROM known_members
WHERE family_id = $1 AND user_id = $2 AND membership_generation = $3;

-- name: DeleteTaskAssigneesGeneration :exec
DELETE FROM task_assignees
WHERE family_id = $1 AND user_id = $2 AND membership_generation = $3;

-- name: DeletePendingRemindersGeneration :exec
WITH closed AS (
    UPDATE task_reminders AS u
    SET acked_at = COALESCE(u.acked_at, NOW()), push_delivered_at = COALESCE(u.push_delivered_at, NOW())
    WHERE u.family_id = $1 AND u.user_id = $2 AND u.membership_generation = $3
      AND (u.acked_at IS NULL) <> (u.push_delivered_at IS NULL)
)
DELETE FROM task_reminders AS d
WHERE d.family_id = $1 AND d.user_id = $2 AND d.membership_generation = $3
  AND d.acked_at IS NULL AND d.push_delivered_at IS NULL;

-- name: DeleteDigestSendsGeneration :exec
DELETE FROM digest_sends
WHERE family_id = $1 AND user_id = $2 AND membership_generation = $3;

-- name: DeleteGoogleConnectionGeneration :exec
DELETE FROM google_connections
WHERE family_id = $1 AND user_id = $2 AND membership_generation = $3;

-- name: DeleteCalendarLinksGeneration :exec
DELETE FROM calendar_links
WHERE family_id = $1 AND user_id = $2 AND membership_generation = $3;

-- name: UpsertKnownMemberGeneration :exec
INSERT INTO known_members (family_id, user_id, email, membership_generation)
VALUES ($1, $2, $3, $4)
ON CONFLICT (family_id, user_id) DO UPDATE
SET email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE known_members.email END,
    membership_generation = EXCLUDED.membership_generation,
    seen_at = NOW();
