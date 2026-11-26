-- name: SharesOnNotes :many
SELECT *
FROM shares
WHERE family_id = sqlc.arg(family_id)
  AND note_id = ANY (sqlc.arg(note_ids)::bigint[])
ORDER BY created_at, id;

-- name: SharesOnNotebooks :many
SELECT *
FROM shares
WHERE family_id = sqlc.arg(family_id)
  AND notebook_id = ANY (sqlc.arg(notebook_ids)::bigint[])
ORDER BY created_at, id;

-- name: LockMember :exec
SELECT pg_advisory_xact_lock(hashtextextended(
    sqlc.arg(family_id)::uuid::text || '/' || sqlc.arg(user_id)::uuid::text, 0));

-- name: MemberRecordedRemoved :many
SELECT removed
FROM notes_member_revisions
WHERE family_id = sqlc.arg(family_id)
  AND user_id = sqlc.arg(user_id);

-- name: VisibleNoteIDs :many
SELECT n.id
FROM notes n
WHERE n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL
  AND n.id = ANY (sqlc.arg(note_ids)::bigint[])
  AND (n.owner_user_id IS NULL
    OR n.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM shares s
               WHERE s.note_id = n.id
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid))
    OR EXISTS (SELECT 1
               FROM shares s
                        CROSS JOIN groups g
               WHERE g.id = s.notebook_id
                 AND s.notebook_id = n.group_id
                 AND (g.owner_user_id = n.owner_user_id OR (g.home AND s.subject = 2))
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
ORDER BY n.id;

-- name: VisibleNotebookIDs :many
SELECT g.id
FROM groups g
WHERE g.family_id = sqlc.arg(family_id)
  AND g.id = ANY (sqlc.arg(notebook_ids)::bigint[])
  AND (g.owner_user_id IS NULL
    OR g.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM shares s
               WHERE s.notebook_id = g.id
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
ORDER BY g.id;
