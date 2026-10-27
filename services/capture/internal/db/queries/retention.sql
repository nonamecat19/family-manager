-- name: DeleteOldCapturedNotifications :execrows
DELETE FROM captured_notifications
WHERE family_id = $1 AND user_id = $2
  AND received_at < $3;

-- name: DeleteOldDeletedNotificationKeys :execrows
DELETE FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2
  AND deleted_at < $3;

-- name: CountCapturedNotifications :one
SELECT COUNT(*)::int FROM captured_notifications
WHERE family_id = $1 AND user_id = $2;

-- name: CountDeletedNotificationKeys :one
SELECT COUNT(*)::int FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2;