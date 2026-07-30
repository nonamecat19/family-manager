-- name: InsertPrefillRule :one
INSERT INTO prefill_rules (family_id, user_id, membership_generation, match_kind, match_value, account_id, category_id)
SELECT $1, $2, capture_memberships.membership_generation, $3, $4, $5, $6 FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2
ON CONFLICT (family_id, user_id, match_kind, match_value) DO UPDATE SET
    membership_generation = EXCLUDED.membership_generation,
    account_id = EXCLUDED.account_id,
    category_id = EXCLUDED.category_id,
    updated_at = NOW()
RETURNING *;

-- name: GetPrefillRule :one
SELECT * FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND match_kind = $3 AND match_value = $4
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);

-- name: ListPrefillRules :many
SELECT * FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2)
ORDER BY match_kind, match_value;

-- name: UpdatePrefillRule :one
UPDATE prefill_rules
SET account_id = sqlc.narg('account_id')::uuid,
    category_id = sqlc.narg('category_id')::uuid,
    updated_at = NOW()
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND match_kind = $3 AND match_value = $4
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2)
RETURNING *;

-- name: DeletePrefillRule :execrows
DELETE FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND match_kind = $3 AND match_value = $4
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);

-- name: ClearPrefillRules :execrows
DELETE FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);

-- name: FindPrefillRuleByCardHint :one
SELECT * FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND match_kind = 'card_hint' AND match_value = $3
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);

-- name: FindPrefillRuleByMerchant :one
SELECT * FROM prefill_rules
WHERE prefill_rules.family_id = $1 AND prefill_rules.user_id = $2 AND match_kind = 'merchant' AND match_value = $3
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2);
