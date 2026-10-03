-- name: MembershipEnded :one
SELECT EXISTS (
    SELECT 1
    FROM notes_member_revisions
    WHERE family_id = sqlc.arg(family_id)
      AND user_id = sqlc.arg(user_id)
      AND removed
      AND revision > sqlc.arg(generation)::bigint
) AS ended;
