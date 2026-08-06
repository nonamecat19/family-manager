-- name: AttachmentFind :many
SELECT * FROM note_attachments WHERE id = sqlc.arg(id) AND family_id = sqlc.arg(family_id);

-- name: AttachmentPending :many
SELECT *
FROM note_attachments
WHERE family_id = sqlc.arg(family_id)
  AND uploaded_by_user_id = sqlc.arg(user_id)
  AND note_id = sqlc.arg(note_id)
  AND client_upload_id = sqlc.arg(client_upload_id)
  AND confirmed_at IS NULL
FOR UPDATE;

-- name: AttachmentInsertPending :many
INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name, content_type, size_bytes,
                              object_key, upload_key, client_upload_id)
VALUES (sqlc.arg(family_id), sqlc.arg(note_id), sqlc.arg(user_id), sqlc.arg(file_name), sqlc.arg(content_type),
        sqlc.arg(size_bytes), sqlc.arg(object_key), sqlc.arg(upload_key), sqlc.arg(client_upload_id))
ON CONFLICT (family_id, uploaded_by_user_id, note_id, client_upload_id)
    WHERE confirmed_at IS NULL AND client_upload_id IS NOT NULL DO NOTHING
RETURNING *;

-- name: AttachmentInsert :one
INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name, content_type, size_bytes,
                              object_key, upload_key, confirmed_at)
VALUES (sqlc.arg(family_id), sqlc.arg(note_id), sqlc.arg(user_id), sqlc.arg(file_name), sqlc.arg(content_type),
        sqlc.arg(size_bytes), sqlc.arg(object_key), sqlc.narg(upload_key),
        CASE WHEN sqlc.arg(confirmed)::boolean THEN now() END)
RETURNING *;

-- name: AttachmentMarkConfirmed :exec
UPDATE note_attachments SET confirmed_at = now() WHERE id = sqlc.arg(id) AND confirmed_at IS NULL;

-- name: AttachmentKept :many
SELECT * FROM note_attachments WHERE note_id = sqlc.arg(note_id) AND object_key = sqlc.arg(object_key);

-- name: AttachmentsOnNote :many
SELECT * FROM note_attachments WHERE note_id = sqlc.arg(note_id) AND confirmed_at IS NOT NULL ORDER BY id;
