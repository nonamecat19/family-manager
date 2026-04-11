-- name: NotebookInFamily :many
SELECT *
FROM groups
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: NotebooksByIDs :many
SELECT *
FROM groups
WHERE id = ANY (sqlc.arg(ids)::bigint[]);

-- name: NotebookInsert :one
INSERT INTO groups (title, color, version, created_at, updated_at, family_id, owner_user_id, home)
VALUES (sqlc.arg(title), sqlc.arg(color), 0, sqlc.arg(at), sqlc.arg(at), sqlc.arg(family_id),
        sqlc.narg(owner_user_id), sqlc.arg(home))
RETURNING *;

-- name: NotebookUpdate :many
UPDATE groups
SET title         = sqlc.arg(title),
    color         = sqlc.arg(color),
    version       = version + 1,
    updated_at    = sqlc.arg(at),
    owner_user_id = sqlc.narg(owner_user_id)
WHERE id = sqlc.arg(id)
  AND version = sqlc.arg(version)
RETURNING *;

-- name: NotebookDelete :execrows
DELETE
FROM groups
WHERE id = sqlc.arg(id)
  AND version = sqlc.arg(version);

-- name: NotebookClearNotes :exec
UPDATE notes
SET group_id = NULL
WHERE group_id = sqlc.arg(notebook_id)
  AND family_id = sqlc.arg(family_id);

-- name: NotebooksVisible :many
SELECT sqlc.embed(g),
       (SELECT count(*)
        FROM notes n
        WHERE n.family_id = sqlc.arg(family_id)
          AND n.deleted_at IS NULL
          AND (n.owner_user_id IS NULL
            OR n.owner_user_id = sqlc.narg(user_id)::uuid
            OR EXISTS (SELECT 1
                       FROM shares s
                       WHERE s.note_id = n.id
                         AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid))
            OR EXISTS (SELECT 1
                       FROM shares s
                                CROSS JOIN groups ng
                       WHERE ng.id = s.notebook_id
                         AND s.notebook_id = n.group_id
                         AND (ng.owner_user_id = n.owner_user_id OR (ng.home AND s.subject = 2))
                         AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
          AND n.group_id = g.id)::bigint AS note_count
FROM groups g
WHERE g.family_id = sqlc.arg(family_id)
  AND (g.owner_user_id IS NULL
    OR g.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM shares s
               WHERE s.notebook_id = g.id
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
ORDER BY g.id;

-- name: NotebookNoteCount :one
SELECT count(*)::bigint AS note_count
FROM notes n
WHERE n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL
  AND (n.owner_user_id IS NULL
    OR n.owner_user_id = sqlc.narg(user_id)::uuid
    OR EXISTS (SELECT 1
               FROM shares s
               WHERE s.note_id = n.id
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid))
    OR EXISTS (SELECT 1
               FROM shares s
                        CROSS JOIN groups ng
               WHERE ng.id = s.notebook_id
                 AND s.notebook_id = n.group_id
                 AND (ng.owner_user_id = n.owner_user_id OR (ng.home AND s.subject = 2))
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)))
  AND n.group_id = sqlc.arg(notebook_id);

-- name: HomeClaim :execrows
INSERT INTO family_homes (family_id)
VALUES (sqlc.arg(family_id))
ON CONFLICT DO NOTHING;

-- name: HomeShareWithFamily :exec
INSERT INTO shares (family_id, notebook_id, subject, member_user_id, permission, granted_by_user_id, version,
                    created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(notebook_id), 2, NULL, 2, sqlc.arg(granted_by_user_id), 0, now(), now())
ON CONFLICT (notebook_id) WHERE notebook_id IS NOT NULL AND subject = 2
    DO UPDATE SET permission         = EXCLUDED.permission,
                  granted_by_user_id = EXCLUDED.granted_by_user_id,
                  version            = shares.version + 1,
                  updated_at         = now();
