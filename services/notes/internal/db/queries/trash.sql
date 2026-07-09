-- name: TrashDetachChildren :exec
UPDATE notes
SET parent_id = NULL
WHERE parent_id = sqlc.arg(id);

-- name: TrashPurge :exec
DELETE
FROM notes
WHERE id = sqlc.arg(id)
  AND deleted_at IS NOT NULL;
