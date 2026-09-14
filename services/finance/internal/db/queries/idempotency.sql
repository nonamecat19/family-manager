-- name: GetLockTimeout :one
SELECT current_setting('lock_timeout')::text;

-- name: SetLockTimeout :exec
SELECT set_config('lock_timeout', sqlc.arg(value)::text, true);

-- name: LockCommandKey :exec
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));

-- name: GetCommandResult :one
SELECT request_hash, response
FROM command_results
WHERE family_id = sqlc.arg(family_id) AND user_id = sqlc.arg(user_id)
  AND rpc = sqlc.arg(rpc) AND key = sqlc.arg(key)
  AND expires_at > sqlc.arg(now)::timestamptz;

-- name: SaveCommandResult :exec
INSERT INTO command_results (family_id, user_id, rpc, key, request_hash, response, created_at, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (family_id, user_id, rpc, key) DO UPDATE SET
    request_hash = EXCLUDED.request_hash,
    response = EXCLUDED.response,
    created_at = EXCLUDED.created_at,
    expires_at = EXCLUDED.expires_at;

-- name: DeleteExpiredCommandResults :execrows
DELETE FROM command_results
WHERE expires_at <= sqlc.arg(now)::timestamptz;
