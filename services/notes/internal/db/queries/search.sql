-- name: SearchVisibleNotes :many
SELECT sqlc.embed(n),
       g.owner_user_id AS notebook_owner_user_id,
       g.home AS notebook_home,
       g.title AS notebook_title
FROM notes n
         LEFT JOIN groups g ON g.id = n.group_id
WHERE n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL
  AND NOT n.archived
  AND n.id = ANY (sqlc.arg(note_ids)::bigint[])
  AND (n.owner_user_id IS NULL
    OR n.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM shares s
               WHERE s.note_id = n.id
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid))
    OR EXISTS (SELECT 1
               FROM shares s
                        CROSS JOIN groups sg
               WHERE sg.id = s.notebook_id
                 AND s.notebook_id = n.group_id
                 AND (sg.owner_user_id = n.owner_user_id OR (sg.home AND s.subject = 2))
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
ORDER BY n.updated_at DESC, n.id DESC
LIMIT sqlc.arg(row_limit);
