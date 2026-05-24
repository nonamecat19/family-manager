-- name: ApplyMemberRevision :execrows
INSERT INTO recipe_member_revisions (family_id, user_id, revision, removed)
VALUES (sqlc.arg(family_id), sqlc.arg(user_id), sqlc.arg(revision), sqlc.arg(removed))
ON CONFLICT (family_id, user_id) DO UPDATE
SET revision = EXCLUDED.revision,
    removed = EXCLUDED.removed,
    applied_at = NOW()
WHERE recipe_member_revisions.revision < EXCLUDED.revision;

-- name: GetMemberRevision :one
SELECT revision, removed FROM recipe_member_revisions
WHERE family_id = $1 AND user_id = $2;
