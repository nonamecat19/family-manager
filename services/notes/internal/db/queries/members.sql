-- name: ApplyMemberRevision :execrows
INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)
VALUES (sqlc.arg(family_id), sqlc.arg(user_id), sqlc.arg(revision), sqlc.arg(removed))
ON CONFLICT (family_id, user_id) DO UPDATE
    SET revision = EXCLUDED.revision, removed = EXCLUDED.removed, applied_at = now()
WHERE notes_member_revisions.revision < EXCLUDED.revision;

-- name: DeleteMemberShares :execrows
DELETE FROM shares
WHERE family_id = sqlc.arg(family_id)
  AND subject = 1
  AND member_user_id = sqlc.arg(user_id);

-- name: DeleteMemberSharesBefore :execrows
DELETE FROM shares
WHERE family_id = sqlc.arg(family_id)
  AND subject = 1
  AND member_user_id = sqlc.arg(user_id)
  AND updated_at <= sqlc.arg(occurred_at)::timestamptz;
