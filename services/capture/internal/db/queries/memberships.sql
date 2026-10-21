-- name: LockCaptureMembership :one
WITH baseline AS (
    INSERT INTO capture_memberships (family_id, user_id, revision, membership_generation, active)
    SELECT $1, $2, 0, 0, true
    WHERE sqlc.arg('membership_generation')::bigint = 0
    ON CONFLICT (family_id, user_id) DO NOTHING
)
SELECT capture_memberships.membership_generation, capture_memberships.active
FROM capture_memberships
WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2
FOR UPDATE;

-- name: ApplyCaptureMemberJoined :one
INSERT INTO capture_memberships (family_id, user_id, revision, membership_generation, active)
VALUES ($1, $2, $3, $4, true)
ON CONFLICT (family_id, user_id) DO UPDATE SET
    revision = EXCLUDED.revision,
    membership_generation = EXCLUDED.membership_generation,
    active = true,
    updated_at = NOW()
WHERE capture_memberships.revision < EXCLUDED.revision
RETURNING revision, membership_generation, active;

-- name: ApplyCaptureMemberRemoved :one
INSERT INTO capture_memberships (family_id, user_id, revision, membership_generation, active)
VALUES ($1, $2, $3, $4, false)
ON CONFLICT (family_id, user_id) DO UPDATE SET
    revision = EXCLUDED.revision,
    membership_generation = EXCLUDED.membership_generation,
    active = false,
    updated_at = NOW()
WHERE capture_memberships.revision < EXCLUDED.revision
RETURNING revision, membership_generation, active;

-- name: CleanupCaptureGenerationOnMemberRemoved :execrows
DELETE FROM suggestions
WHERE family_id = $1 AND user_id = $2 AND membership_generation <= $3;

-- name: CleanupCapturedGenerationOnMemberRemoved :execrows
DELETE FROM captured_notifications
WHERE family_id = $1 AND user_id = $2 AND membership_generation <= $3;

-- name: CleanupDeletedKeysGenerationOnMemberRemoved :execrows
DELETE FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2 AND membership_generation <= $3;

-- name: CleanupPrefillGenerationOnMemberRemoved :execrows
DELETE FROM prefill_rules
WHERE family_id = $1 AND user_id = $2 AND membership_generation <= $3;

-- name: CleanupSettingsGenerationOnMemberRemoved :execrows
DELETE FROM capture_settings
WHERE family_id = $1 AND user_id = $2 AND membership_generation <= $3;
