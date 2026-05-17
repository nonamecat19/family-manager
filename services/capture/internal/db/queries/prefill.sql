-- name: InsertPrefillRule :one
INSERT INTO prefill_rules (family_id, user_id, match_kind, match_value, account_id, category_id)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (family_id, user_id, match_kind, match_value) DO NOTHING
RETURNING *;

-- name: GetPrefillRule :one
SELECT * FROM prefill_rules
WHERE family_id = $1 AND user_id = $2 AND match_kind = $3 AND match_value = $4;

-- name: ListPrefillRules :many
SELECT * FROM prefill_rules
WHERE family_id = $1 AND user_id = $2
ORDER BY match_kind, match_value;

-- name: UpdatePrefillRule :one
UPDATE prefill_rules
SET account_id = sqlc.narg('account_id')::uuid,
    category_id = sqlc.narg('category_id')::uuid,
    updated_at = NOW()
WHERE family_id = $1 AND user_id = $2 AND match_kind = $3 AND match_value = $4
RETURNING *;

-- name: DeletePrefillRule :execrows
DELETE FROM prefill_rules
WHERE family_id = $1 AND user_id = $2 AND match_kind = $3 AND match_value = $4;

-- name: ClearPrefillRules :execrows
DELETE FROM prefill_rules
WHERE family_id = $1 AND user_id = $2;

-- name: CleanupPrefillRulesOnFamilyMemberRemoved :execrows
DELETE FROM prefill_rules
WHERE family_id = $1 AND user_id = $2;

-- name: FindPrefillRuleByCardHint :one
SELECT * FROM prefill_rules
WHERE family_id = $1 AND user_id = $2 AND match_kind = 'card_hint' AND match_value = $3;

-- name: FindPrefillRuleByMerchant :one
SELECT * FROM prefill_rules
WHERE family_id = $1 AND user_id = $2 AND match_kind = 'merchant' AND match_value = $3;