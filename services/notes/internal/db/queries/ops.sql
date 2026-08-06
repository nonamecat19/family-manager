-- name: H3LockNote :many
SELECT id FROM notes WHERE id = sqlc.arg(id) AND family_id = sqlc.arg(family_id) FOR UPDATE;

-- name: H3LiveNote :many
SELECT sqlc.embed(n),
       g.id AS notebook_id,
       g.owner_user_id AS notebook_owner_user_id,
       g.home AS notebook_home,
       g.title AS notebook_title
FROM notes n
         LEFT JOIN groups g ON g.id = n.group_id
WHERE n.id = sqlc.arg(id)
  AND n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL;

-- name: H3Starred :one
SELECT EXISTS (SELECT 1 FROM note_stars WHERE note_id = sqlc.arg(note_id) AND user_id = sqlc.narg(user_id)::uuid);

-- name: H3Tombstones :many
SELECT block_id, after_block_id FROM note_tombstones WHERE note_id = sqlc.arg(note_id);

-- name: H3ClearTombstones :exec
DELETE FROM note_tombstones WHERE note_id = sqlc.arg(note_id);

-- name: H3InsertTombstones :exec
INSERT INTO note_tombstones (note_id, block_id, after_block_id)
SELECT sqlc.arg(note_id)::bigint, t.block_id, a.after_block_id
FROM unnest(sqlc.arg(block_ids)::text[]) WITH ORDINALITY AS t(block_id, n)
         JOIN unnest(sqlc.arg(after_block_ids)::text[]) WITH ORDINALITY AS a(after_block_id, n) USING (n);

-- name: H3WriteDocument :one
UPDATE notes
SET title                  = sqlc.arg(title),
    blocks                 = sqlc.narg(blocks),
    content                = sqlc.narg(content),
    title_revision         = sqlc.arg(title_revision),
    revision_seq           = sqlc.arg(revision_seq),
    last_edited_by_user_id = sqlc.narg(last_edited_by_user_id),
    version                = version + 1,
    updated_at             = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: OpRemembered :many
SELECT op_id, block_id, base_before, revision_after, conflict_kind, new_block_id
FROM note_ops
WHERE note_id = sqlc.arg(note_id)
  AND user_id = sqlc.arg(user_id)
  AND op_id = ANY (sqlc.arg(op_ids)::text[]);

-- name: OpRemember :exec
INSERT INTO note_ops (note_id, user_id, op_id, block_id, base_before, revision_after, conflict_kind, new_block_id)
VALUES (sqlc.arg(note_id), sqlc.arg(user_id), sqlc.arg(op_id), sqlc.arg(block_id), sqlc.narg(base_before),
        sqlc.narg(revision_after), sqlc.arg(conflict_kind), sqlc.arg(new_block_id));
