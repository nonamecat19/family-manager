-- name: CommentInsert :one
INSERT INTO note_comments (family_id, note_id, author_user_id, body, resolved, version, created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(note_id), sqlc.arg(author_user_id), sqlc.arg(body), false, 0, sqlc.arg(at),
        sqlc.arg(at))
RETURNING *;

-- name: CommentsForNote :many
SELECT *
FROM note_comments
WHERE family_id = sqlc.arg(family_id)
  AND note_id = sqlc.arg(note_id)
  AND (sqlc.arg(include_resolved)::boolean OR NOT resolved)
ORDER BY created_at, id;

-- name: CommentByID :many
SELECT *
FROM note_comments
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: CommentResolve :one
UPDATE note_comments
SET resolved = sqlc.arg(resolved), version = version + 1, updated_at = sqlc.arg(at)
WHERE id = sqlc.arg(id)
RETURNING *;
