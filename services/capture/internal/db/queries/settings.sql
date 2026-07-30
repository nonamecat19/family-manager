-- name: GetCaptureSettings :one
SELECT * FROM capture_settings
WHERE capture_settings.family_id = $1 AND capture_settings.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);

-- name: UpsertCaptureSettings :one
INSERT INTO capture_settings (family_id, user_id, membership_generation, enabled, allowed_packages)
SELECT $1, $2, capture_memberships.membership_generation, $3, $4 FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2
ON CONFLICT (family_id, user_id) DO UPDATE SET
    membership_generation = EXCLUDED.membership_generation,
    enabled = EXCLUDED.enabled,
    allowed_packages = EXCLUDED.allowed_packages,
    updated_at = NOW()
RETURNING *;

-- name: UpdateCaptureSettings :one
UPDATE capture_settings
SET enabled = COALESCE(sqlc.narg('enabled')::bool, enabled),
    allowed_packages = COALESCE(sqlc.narg('allowed_packages')::text[], allowed_packages),
    updated_at = NOW()
WHERE capture_settings.family_id = $1 AND capture_settings.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2)
RETURNING *;
