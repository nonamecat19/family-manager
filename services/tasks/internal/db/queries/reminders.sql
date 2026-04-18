-- name: UpsertReminder :exec
INSERT INTO task_reminders (family_id, user_id, kind, item_id, occurrence, remind_at, membership_generation)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (family_id, user_id, kind, item_id, occurrence) DO UPDATE
SET remind_at = EXCLUDED.remind_at
   , membership_generation = EXCLUDED.membership_generation
WHERE task_reminders.acked_at IS NULL AND task_reminders.snoozed_until IS NULL;

-- name: DeletePendingRemindersForItem :exec
WITH closed AS (
    UPDATE task_reminders AS u
    SET acked_at = COALESCE(u.acked_at, NOW()), push_delivered_at = COALESCE(u.push_delivered_at, NOW())
    WHERE u.family_id = $1 AND u.kind = $2 AND u.item_id = $3
      AND (u.acked_at IS NULL) <> (u.push_delivered_at IS NULL)
)
DELETE FROM task_reminders AS d
WHERE d.family_id = $1 AND d.kind = $2 AND d.item_id = $3
  AND d.acked_at IS NULL AND d.push_delivered_at IS NULL;

-- name: DeleteUndeliveredRemindersForItem :exec
DELETE FROM task_reminders
WHERE family_id = $1 AND kind = $2 AND item_id = $3 AND acked_at IS NULL AND push_delivered_at IS NULL;

-- name: DeletePendingRemindersForItemExcept :exec
WITH closed AS (
    UPDATE task_reminders AS u
    SET acked_at = COALESCE(u.acked_at, NOW()), push_delivered_at = COALESCE(u.push_delivered_at, NOW())
    WHERE u.family_id = $1 AND u.kind = $2 AND u.item_id = $3
      AND (u.acked_at IS NULL) <> (u.push_delivered_at IS NULL)
      AND NOT (u.user_id = ANY(COALESCE(sqlc.arg(keep_users)::uuid[], '{}')) AND u.occurrence = sqlc.arg(keep_occurrence)::text)
)
DELETE FROM task_reminders AS d
WHERE d.family_id = $1 AND d.kind = $2 AND d.item_id = $3
  AND d.acked_at IS NULL AND d.push_delivered_at IS NULL
  AND NOT (d.user_id = ANY(COALESCE(sqlc.arg(keep_users)::uuid[], '{}')) AND d.occurrence = sqlc.arg(keep_occurrence)::text);

-- name: GetReminder :one
SELECT * FROM task_reminders
WHERE id = $1 AND family_id = $2 AND user_id = $3;

-- name: ListDueRemindersForUser :many
SELECT r.* FROM task_reminders r
WHERE r.family_id = sqlc.arg(family_id) AND r.user_id = sqlc.arg(user_id)
  AND r.acked_at IS NULL AND r.remind_at <= sqlc.arg(now) AND r.remind_at > sqlc.arg(not_before)
  AND NOT EXISTS (SELECT 1 FROM reminder_deliveries d WHERE d.reminder_id = r.id AND d.channel = sqlc.arg(channel)::text)
ORDER BY r.remind_at, r.id
LIMIT 50;

-- name: ListDueReminders :many
SELECT r.* FROM task_reminders r
WHERE r.push_delivered_at IS NULL AND r.remind_at <= sqlc.arg(now)
ORDER BY r.remind_at, r.id
LIMIT sqlc.arg(max_rows);

-- name: AckReminder :execrows
UPDATE task_reminders
SET acked_at = NOW()
WHERE id = $1 AND family_id = $2 AND user_id = $3 AND acked_at IS NULL;

-- name: MarkReminderPushed :execrows
UPDATE task_reminders
SET push_delivered_at = NOW()
WHERE id = $1 AND family_id = $2 AND user_id = $3 AND remind_at = $4 AND push_delivered_at IS NULL;

-- name: SnoozeReminder :one
UPDATE task_reminders
SET remind_at = $4, snoozed_until = $4, acked_at = NULL, push_delivered_at = NULL
WHERE id = $1 AND family_id = $2 AND user_id = $3
RETURNING *;

-- name: ClearDeliveries :exec
DELETE FROM reminder_deliveries
WHERE reminder_id = $1 AND family_id = $2;

-- name: RecordDelivery :exec
INSERT INTO reminder_deliveries (reminder_id, family_id, channel)
VALUES ($1, $2, $3)
ON CONFLICT (reminder_id, channel) DO UPDATE SET delivered_at = NOW();

-- name: GetDigestSent :one
SELECT EXISTS (
    SELECT 1 FROM digest_sends WHERE family_id = $1 AND user_id = $2 AND sent_on = $3
);

-- name: MarkDigestSent :exec
INSERT INTO digest_sends (family_id, user_id, sent_on, membership_generation)
VALUES ($1, $2, $3, $4)
ON CONFLICT DO NOTHING;

-- name: DeletePendingRemindersForUser :exec
WITH closed AS (
    UPDATE task_reminders AS u
    SET acked_at = COALESCE(u.acked_at, NOW()), push_delivered_at = COALESCE(u.push_delivered_at, NOW())
    WHERE u.family_id = $1 AND u.user_id = $2
      AND (u.acked_at IS NULL) <> (u.push_delivered_at IS NULL)
)
DELETE FROM task_reminders AS d
WHERE d.family_id = $1 AND d.user_id = $2
  AND d.acked_at IS NULL AND d.push_delivered_at IS NULL;
