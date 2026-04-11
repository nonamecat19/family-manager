-- name: NoteInFamily :many
SELECT *
FROM notes
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: NoteLiveInFamily :many
SELECT *
FROM notes
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id)
  AND deleted_at IS NULL;

-- name: NoteLockForWrite :exec
SELECT id
FROM notes
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id)
    FOR UPDATE;

-- name: NoteLockCreation :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(key)::text, 0));

-- name: NoteByClientID :many
SELECT *
FROM notes
WHERE family_id = sqlc.arg(family_id)
  AND owner_user_id = sqlc.arg(owner_user_id)
  AND client_id = sqlc.arg(client_id);

-- name: NoteInsert :one
INSERT INTO notes (title, content, status, priority, parent_id, group_id, version, created_at, updated_at, family_id,
                   owner_user_id, archived, blocks, deleted_at, last_edited_by_user_id, client_id, title_revision,
                   revision_seq)
VALUES (sqlc.arg(title), sqlc.narg(content), 'ACTIVE', 'NORMAL', NULL, sqlc.narg(group_id), 0, sqlc.arg(at),
        sqlc.arg(at), sqlc.arg(family_id), sqlc.narg(owner_user_id), false, sqlc.narg(blocks), NULL,
        sqlc.narg(last_edited_by_user_id), sqlc.narg(client_id), sqlc.arg(title_revision), sqlc.arg(revision_seq))
RETURNING *;

-- name: NoteUpdate :many
UPDATE notes
SET title                  = sqlc.arg(title),
    content                = sqlc.narg(content),
    status                 = sqlc.arg(status),
    priority               = sqlc.arg(priority),
    parent_id              = sqlc.narg(parent_id),
    group_id               = sqlc.narg(group_id),
    version                = version + 1,
    updated_at             = sqlc.arg(at),
    owner_user_id          = sqlc.narg(owner_user_id),
    archived               = sqlc.arg(archived),
    blocks                 = sqlc.narg(blocks),
    deleted_at             = sqlc.narg(deleted_at),
    last_edited_by_user_id = sqlc.narg(last_edited_by_user_id),
    title_revision         = sqlc.arg(title_revision),
    revision_seq           = sqlc.arg(revision_seq)
WHERE id = sqlc.arg(id)
  AND version = sqlc.arg(version)
RETURNING *;

-- name: NoteStarAdd :exec
INSERT INTO note_stars (note_id, user_id)
VALUES (sqlc.arg(note_id), sqlc.arg(user_id))
ON CONFLICT DO NOTHING;

-- name: NoteStarRemove :exec
DELETE
FROM note_stars
WHERE note_id = sqlc.arg(note_id)
  AND user_id = sqlc.arg(user_id);

-- name: NoteStarOwnerFlag :exec
UPDATE notes
SET starred = sqlc.arg(starred)
WHERE id = sqlc.arg(id);

-- name: NoteStarredAmong :many
SELECT note_id
FROM note_stars
WHERE user_id = sqlc.arg(user_id)
  AND note_id = ANY (sqlc.arg(note_ids)::bigint[]);

-- name: NoteTombstones :many
SELECT block_id, after_block_id
FROM note_tombstones
WHERE note_id = sqlc.arg(note_id);

-- name: NoteTombstonesClear :exec
DELETE
FROM note_tombstones
WHERE note_id = sqlc.arg(note_id);

-- name: NoteTombstoneAdd :exec
INSERT INTO note_tombstones (note_id, block_id, after_block_id)
VALUES (sqlc.arg(note_id), sqlc.arg(block_id), sqlc.arg(after_block_id));
