-- name: UpsertPushToken :execrows
INSERT INTO push_tokens (token, user_id, family_id, platform, app, device_id)
SELECT sqlc.arg(token)::text, sqlc.arg(user_id)::uuid,
    CASE WHEN EXISTS (
        SELECT 1 FROM user_family_revisions r
        WHERE r.family_id = sqlc.narg(family_id)::uuid AND r.user_id = sqlc.arg(user_id)::uuid
          AND r.removed AND r.revision > sqlc.arg(membership_generation)::bigint
    ) THEN NULL ELSE sqlc.narg(family_id)::uuid END,
    sqlc.arg(platform)::text, sqlc.arg(app)::text, sqlc.arg(device_id)::text
ON CONFLICT (token) DO UPDATE
SET user_id    = EXCLUDED.user_id,
    family_id  = EXCLUDED.family_id,
    platform   = EXCLUDED.platform,
    app        = EXCLUDED.app,
    device_id  = EXCLUDED.device_id,
    updated_at = NOW()
WHERE push_tokens.user_id = EXCLUDED.user_id
   OR (push_tokens.device_id <> '' AND push_tokens.device_id = EXCLUDED.device_id);

-- name: DeleteUserPushToken :execrows
DELETE FROM push_tokens
WHERE token = $1 AND user_id = $2;

-- name: DeleteDeadPushTokens :execrows
DELETE FROM push_tokens p
USING (
    SELECT unnest(@tokens::text[]) AS token,
           unnest(@sent_at::timestamptz[]) AS sent_at
) d
WHERE p.token = d.token
  AND p.updated_at < d.sent_at;

-- name: ListFamilyPushTokens :many
SELECT * FROM push_tokens
WHERE family_id = $1
ORDER BY user_id, created_at;

-- name: ListUserPushTokens :many
SELECT * FROM push_tokens
WHERE user_id = $1
ORDER BY created_at;

-- name: SetUserFamily :exec
UPDATE push_tokens
SET family_id = $2, updated_at = NOW()
WHERE user_id = $1;

-- name: ClearUserFamily :exec
UPDATE push_tokens
SET family_id = NULL, updated_at = NOW()
WHERE user_id = $1 AND family_id = $2;

-- name: ApplyUserFamilyRevision :one
WITH applied AS (
    INSERT INTO user_family_revisions (family_id, user_id, revision, removed)
    VALUES (sqlc.arg(family_id), sqlc.arg(user_id), sqlc.arg(revision), sqlc.arg(removed))
    ON CONFLICT (family_id, user_id) DO UPDATE
    SET revision = EXCLUDED.revision,
        removed = EXCLUDED.removed,
        applied_at = NOW()
    WHERE user_family_revisions.revision < EXCLUDED.revision
       OR (EXCLUDED.revision = 0 AND EXCLUDED.removed
           AND NOT user_family_revisions.removed AND user_family_revisions.revision = 0)
    RETURNING family_id, user_id, removed
), changed AS (
    UPDATE push_tokens AS tokens
    SET family_id = CASE WHEN applied.removed THEN NULL ELSE applied.family_id END,
        updated_at = NOW()
    FROM applied
    WHERE tokens.user_id = applied.user_id
      AND (
          (applied.removed AND tokens.family_id = applied.family_id)
          OR (NOT applied.removed AND sqlc.arg(revision)::bigint > 0 AND sqlc.arg(revision)::bigint >= COALESCE((
              SELECT MAX(other.revision) FROM user_family_revisions AS other
              WHERE other.user_id = applied.user_id AND other.family_id <> applied.family_id
          ), 0))
          OR (NOT applied.removed AND sqlc.arg(revision)::bigint = 0 AND NOT EXISTS (
              SELECT 1 FROM user_family_revisions AS other
              WHERE other.user_id = applied.user_id AND other.family_id <> applied.family_id
                AND NOT other.removed
          ))
      )
    RETURNING tokens.token
)
SELECT EXISTS (SELECT 1 FROM applied) AND (SELECT COUNT(*) >= 0 FROM changed) AS applied;

-- name: GetUserFamilyRevision :one
SELECT revision, removed FROM user_family_revisions
WHERE family_id = $1 AND user_id = $2;
