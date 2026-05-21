-- name: InsertSuggestion :one
INSERT INTO suggestions (family_id, user_id, notification_id, status, amount_minor, currency_code, direction, merchant, card_hint, balance_minor, balance_currency_code, parser_id, occurred_at, suggested_account_id, suggested_category_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
ON CONFLICT (family_id, user_id, notification_id) DO NOTHING
RETURNING *;

-- name: GetSuggestion :one
SELECT * FROM suggestions
WHERE id = $1 AND family_id = $2 AND user_id = $3;

-- name: GetSuggestionByNotification :one
SELECT * FROM suggestions
WHERE notification_id = $1 AND family_id = $2 AND user_id = $3;

-- name: ListSuggestions :many
SELECT * FROM suggestions
WHERE family_id = $1 AND user_id = $2
  AND (sqlc.arg('status')::text = '' OR status = @status)
  AND (sqlc.narg('cursor_occurred_at')::timestamptz IS NULL
       OR occurred_at < @cursor_occurred_at
       OR (occurred_at = @cursor_occurred_at AND id < sqlc.narg('cursor_id')::uuid))
ORDER BY occurred_at DESC, id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: CountPendingSuggestions :one
SELECT COUNT(*)::int FROM suggestions
WHERE family_id = $1 AND user_id = $2 AND status = 'pending';

-- name: UpdateSuggestionStatus :one
UPDATE suggestions
SET status = $4, decided_at = $5, finance_transaction_id = $6, updated_at = NOW()
WHERE id = $1 AND family_id = $2 AND user_id = $3 AND status = 'pending'
RETURNING *;

-- name: UpdateSuggestionAccountCategory :one
UPDATE suggestions
SET suggested_account_id = sqlc.narg('suggested_account_id')::uuid,
    suggested_category_id = sqlc.narg('suggested_category_id')::uuid,
    updated_at = NOW()
WHERE id = $1 AND family_id = $2 AND user_id = $3
RETURNING *;

-- name: DeleteSuggestion :execrows
DELETE FROM suggestions
WHERE id = $1 AND family_id = $2 AND user_id = $3;

-- name: CleanupSuggestionsOnFamilyMemberRemoved :execrows
DELETE FROM suggestions
WHERE family_id = $1 AND user_id = $2;