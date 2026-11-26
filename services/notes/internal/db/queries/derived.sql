-- name: NoteVersionsBefore :many
SELECT id, note_id, author_user_id, editor_user_id, title, blocks, created_at
FROM note_versions
WHERE note_id = sqlc.arg(note_id)
  AND id < sqlc.arg(before_id)::bigint
ORDER BY id DESC
LIMIT sqlc.arg(row_limit)::int;

-- name: FindNoteVersion :many
SELECT id, note_id, author_user_id, editor_user_id, title, blocks, created_at
FROM note_versions
WHERE note_id = sqlc.arg(note_id)
  AND id = sqlc.arg(version_id);

-- name: InsertNoteVersion :exec
INSERT INTO note_versions (family_id, note_id, author_user_id, editor_user_id, title, blocks, created_at)
VALUES (sqlc.arg(family_id), sqlc.arg(note_id), sqlc.narg(author_user_id), sqlc.narg(editor_user_id),
        sqlc.arg(title), sqlc.arg(blocks), now());

-- name: PruneNoteVersions :execrows
DELETE FROM note_versions v
WHERE v.created_at < sqlc.arg(cutoff)::timestamptz
  AND v.id NOT IN (SELECT w.id
                   FROM note_versions w
                   WHERE w.note_id = v.note_id
                   ORDER BY w.id DESC
                   LIMIT sqlc.arg(kept)::int);
