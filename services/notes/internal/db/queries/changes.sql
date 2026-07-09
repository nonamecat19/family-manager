-- name: ChangeClaimHome :execrows
INSERT INTO family_homes (family_id)
VALUES (sqlc.arg(family_id))
ON CONFLICT DO NOTHING;

-- name: ChangeInsertHome :one
INSERT INTO groups (title, color, version, created_at, updated_at, family_id, owner_user_id, home)
VALUES (sqlc.arg(title), 'BLUE', 0, sqlc.arg(at), sqlc.arg(at), sqlc.arg(family_id), sqlc.arg(owner_user_id), true)
RETURNING *;
