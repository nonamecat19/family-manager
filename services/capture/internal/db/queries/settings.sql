-- name: GetCaptureSettings :one
SELECT * FROM capture_settings
WHERE family_id = $1 AND user_id = $2;

-- name: UpsertCaptureSettings :one
INSERT INTO capture_settings (family_id, user_id, enabled, allowed_packages)
VALUES ($1, $2, $3, $4)
ON CONFLICT (family_id, user_id) DO UPDATE SET
    enabled = EXCLUDED.enabled,
    allowed_packages = EXCLUDED.allowed_packages,
    updated_at = NOW()
RETURNING *;

-- name: UpdateCaptureSettings :one
UPDATE capture_settings
SET enabled = COALESCE(sqlc.narg('enabled')::bool, enabled),
    allowed_packages = COALESCE(sqlc.narg('allowed_packages')::text[], allowed_packages),
    updated_at = NOW()
WHERE family_id = $1 AND user_id = $2
RETURNING *;

-- name: CleanupCaptureSettingsOnFamilyMemberRemoved :execrows
DELETE FROM capture_settings
WHERE family_id = $1 AND user_id = $2;