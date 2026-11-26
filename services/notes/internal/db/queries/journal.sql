-- name: LatestChangePosition :one
SELECT COALESCE(MAX(position), 0)::bigint AS latest
FROM family_change_counters
WHERE family_id = sqlc.arg(family_id);

-- name: ChangesSince :many
SELECT c.kind, c.entity_id, c.position
FROM note_changes c
WHERE c.family_id = sqlc.arg(family_id)
  AND c.position > sqlc.arg(after)::bigint
  AND (c.owner_user_id IS NULL OR c.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM note_change_audience a
               WHERE a.family_id = c.family_id
                 AND a.kind = c.kind
                 AND a.entity_id = c.entity_id
                 AND a.member_user_id IN (sqlc.narg(user_id)::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
                 AND (a.until_position IS NULL OR a.until_position > sqlc.arg(caught_up)::bigint)))
ORDER BY c.position
LIMIT sqlc.arg(row_limit)::int;

-- name: ForgetOldRemovals :execrows
DELETE FROM note_changes c
WHERE c.changed_at < sqlc.arg(cutoff)::timestamptz
  AND CASE c.kind
          WHEN 1 THEN NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = c.entity_id)
          ELSE NOT EXISTS (SELECT 1 FROM "groups" g WHERE g.id = c.entity_id) END;

-- name: ForgetOrphanAudience :exec
DELETE FROM note_change_audience a
WHERE NOT EXISTS (SELECT 1
                  FROM note_changes c
                  WHERE c.family_id = a.family_id
                    AND c.kind = a.kind
                    AND c.entity_id = a.entity_id);

-- name: InsertActivity :one
INSERT INTO note_activity (family_id, note_id, actor_user_id, kind, detail, version, created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(note_id), sqlc.arg(actor_user_id), sqlc.arg(kind), sqlc.arg(detail), 0,
        sqlc.arg(at), sqlc.arg(at))
RETURNING *;

-- name: ActivityForNote :many
SELECT *
FROM note_activity
WHERE family_id = sqlc.arg(family_id)
  AND note_id = sqlc.arg(note_id)
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(row_limit)::int;
