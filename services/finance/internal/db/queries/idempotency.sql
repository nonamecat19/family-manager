-- name: GetIdempotencyKey :one
SELECT response_body
FROM idempotency_keys
WHERE family_id = $1 AND key = $2;

-- name: GetIdempotencyKeyWithHash :one
SELECT request_hash, operation, response_body
FROM idempotency_keys
WHERE family_id = $1 AND key = $2;

-- name: LockIdempotencyKey :exec
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));

-- name: SetIdempotencyKey :exec
INSERT INTO idempotency_keys (family_id, key, operation, request_hash, response_body)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (family_id, key) DO UPDATE SET
    response_body = EXCLUDED.response_body,
    created_at = NOW();

-- name: DeleteExpiredIdempotencyKeys :exec
DELETE FROM idempotency_keys
WHERE created_at < NOW() - INTERVAL '30 days';
