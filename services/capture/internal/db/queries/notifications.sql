-- name: InsertCapturedNotification :one
INSERT INTO captured_notifications (id, family_id, user_id, device_id, notification_key, package_name, title_sealed, text_sealed, posted_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (family_id, user_id, device_id, notification_key) DO NOTHING
RETURNING *;


-- name: GetCapturedNotification :one
SELECT * FROM captured_notifications
WHERE id = $1 AND family_id = $2 AND user_id = $3;

-- name: ListCapturedNotifications :many
SELECT * FROM captured_notifications
WHERE family_id = $1 AND user_id = $2
  AND (sqlc.narg('cursor_received_at')::timestamptz IS NULL
       OR received_at < @cursor_received_at
       OR (received_at = @cursor_received_at AND id < sqlc.narg('cursor_id')::uuid))
ORDER BY received_at DESC, id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: DeleteCapturedNotification :execrows
DELETE FROM captured_notifications
WHERE id = $1 AND family_id = $2 AND user_id = $3;

-- name: PurgeNotificationText :execrows
UPDATE captured_notifications
SET title_sealed = NULL, text_sealed = NULL
WHERE id = $1 AND family_id = $2 AND user_id = $3;



-- name: InsertDeletedNotificationKey :one
INSERT INTO deleted_notification_keys (family_id, user_id, device_id, notification_key)
VALUES ($1, $2, $3, $4)
ON CONFLICT (family_id, user_id, device_id, notification_key) DO NOTHING
RETURNING *;

-- name: ListDeletedNotificationKeys :many
SELECT * FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2
  AND (sqlc.narg('cursor_deleted_at')::timestamptz IS NULL
       OR deleted_at < @cursor_deleted_at
       OR (deleted_at = @cursor_deleted_at AND device_id < sqlc.narg('cursor_device_id')::text))
ORDER BY deleted_at DESC, device_id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: IsDeletedKey :one
SELECT 1 FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2 AND device_id = $3 AND notification_key = $4;

-- name: PruneTombstonesOlderThan1Year :execrows
DELETE FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2
  AND deleted_at < NOW() - INTERVAL '1 year';

-- name: CleanupOnFamilyMemberRemoved :execrows
DELETE FROM deleted_notification_keys
WHERE family_id = $1 AND user_id = $2;

-- name: CleanupCapturedNotificationsOnFamilyMemberRemoved :execrows
DELETE FROM captured_notifications
WHERE family_id = $1 AND user_id = $2;
