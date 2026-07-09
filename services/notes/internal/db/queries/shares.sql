-- name: ShareUpsertNoteMember :one
INSERT INTO shares (family_id, note_id, subject, member_user_id, permission, granted_by_user_id, version,
                    created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(target_id), 1, sqlc.arg(member_user_id), sqlc.arg(permission),
        sqlc.arg(granted_by), 0, now(), now())
ON CONFLICT (note_id, member_user_id) WHERE note_id IS NOT NULL AND subject = 1
    DO UPDATE SET permission = EXCLUDED.permission, granted_by_user_id = EXCLUDED.granted_by_user_id,
                  version = shares.version + 1, updated_at = now()
RETURNING *;

-- name: ShareUpsertNoteFamily :one
INSERT INTO shares (family_id, note_id, subject, member_user_id, permission, granted_by_user_id, version,
                    created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(target_id), 2, NULL, sqlc.arg(permission), sqlc.arg(granted_by), 0, now(),
        now())
ON CONFLICT (note_id) WHERE note_id IS NOT NULL AND subject = 2
    DO UPDATE SET permission = EXCLUDED.permission, granted_by_user_id = EXCLUDED.granted_by_user_id,
                  version = shares.version + 1, updated_at = now()
RETURNING *;

-- name: ShareUpsertNotebookMember :one
INSERT INTO shares (family_id, notebook_id, subject, member_user_id, permission, granted_by_user_id, version,
                    created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(target_id), 1, sqlc.arg(member_user_id), sqlc.arg(permission),
        sqlc.arg(granted_by), 0, now(), now())
ON CONFLICT (notebook_id, member_user_id) WHERE notebook_id IS NOT NULL AND subject = 1
    DO UPDATE SET permission = EXCLUDED.permission, granted_by_user_id = EXCLUDED.granted_by_user_id,
                  version = shares.version + 1, updated_at = now()
RETURNING *;

-- name: ShareUpsertNotebookFamily :one
INSERT INTO shares (family_id, notebook_id, subject, member_user_id, permission, granted_by_user_id, version,
                    created_at, updated_at)
VALUES (sqlc.arg(family_id), sqlc.arg(target_id), 2, NULL, sqlc.arg(permission), sqlc.arg(granted_by), 0, now(),
        now())
ON CONFLICT (notebook_id) WHERE notebook_id IS NOT NULL AND subject = 2
    DO UPDATE SET permission = EXCLUDED.permission, granted_by_user_id = EXCLUDED.granted_by_user_id,
                  version = shares.version + 1, updated_at = now()
RETURNING *;

-- name: ShareByID :many
SELECT *
FROM shares
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: ShareDelete :execrows
DELETE FROM shares
WHERE id = sqlc.arg(id);

-- name: ShareLiveNote :many
SELECT *
FROM notes
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id)
  AND deleted_at IS NULL;

-- name: ShareAnyNote :many
SELECT *
FROM notes
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: ShareNotebookByID :many
SELECT *
FROM groups
WHERE id = sqlc.arg(id)
  AND family_id = sqlc.arg(family_id);

-- name: ShareNotebooksByIDs :many
SELECT *
FROM groups
WHERE id = ANY (sqlc.arg(ids)::bigint[])
ORDER BY id;

-- name: ShareNotesByIDs :many
SELECT *
FROM notes
WHERE id = ANY (sqlc.arg(ids)::bigint[])
ORDER BY id;

-- name: ShareOwnLiveNotesInNotebook :many
SELECT id
FROM notes
WHERE family_id = sqlc.arg(family_id)
  AND group_id = sqlc.arg(notebook_id)
  AND owner_user_id = sqlc.arg(owner_user_id)
  AND deleted_at IS NULL;

-- name: ShareNotesSharedWithMe :many
SELECT n.*
FROM notes n
WHERE n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL
  AND n.owner_user_id IS NOT NULL
  AND (sqlc.narg(user_id)::uuid IS NULL OR n.owner_user_id <> sqlc.narg(user_id)::uuid)
  AND NOT n.archived
  AND (EXISTS (SELECT 1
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
ORDER BY n.updated_at DESC
LIMIT sqlc.arg(row_limit)::int;

-- name: ShareNotebooksSharedWithMe :many
SELECT g.*
FROM groups g
WHERE g.family_id = sqlc.arg(family_id)
  AND g.owner_user_id IS NOT NULL
  AND (sqlc.narg(user_id)::uuid IS NULL OR g.owner_user_id <> sqlc.narg(user_id)::uuid)
  AND EXISTS (SELECT 1
              FROM shares s
              WHERE s.notebook_id = g.id
                AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid))
ORDER BY g.title;

-- name: ShareStarredAmong :many
SELECT note_id
FROM note_stars
WHERE user_id = sqlc.arg(user_id)
  AND note_id = ANY (sqlc.arg(note_ids)::bigint[]);

-- name: ShareVisibleNoteCount :one
SELECT count(*)
FROM notes n
WHERE n.family_id = sqlc.arg(family_id)
  AND n.deleted_at IS NULL
  AND n.group_id = sqlc.arg(notebook_id)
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
                 AND (s.subject = 2 OR s.member_user_id = sqlc.narg(user_id)::uuid)));
