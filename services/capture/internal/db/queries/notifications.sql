-- name: InsertCapturedNotification :one
INSERT INTO captured_notifications (id, family_id, user_id, membership_generation, device_id, notification_key, package_name, title_sealed, text_sealed, posted_at)
SELECT $1, $2, $3, capture_memberships.membership_generation, $4, $5, $6, $7, $8, $9 FROM capture_memberships WHERE capture_memberships.family_id = $2 AND capture_memberships.user_id = $3
ON CONFLICT (family_id, user_id, device_id, notification_key) DO NOTHING
RETURNING *;


-- name: GetCapturedNotification :one
SELECT * FROM captured_notifications
WHERE id = $1 AND captured_notifications.family_id = $2 AND captured_notifications.user_id = $3
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $2 AND user_id = $3);

-- name: ListCapturedNotifications :many
SELECT * FROM captured_notifications
WHERE captured_notifications.family_id = $1 AND captured_notifications.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $1 AND user_id = $2)
  AND (sqlc.narg('cursor_received_at')::timestamptz IS NULL
       OR received_at < @cursor_received_at
       OR (received_at = @cursor_received_at AND id < sqlc.narg('cursor_id')::uuid))
ORDER BY received_at DESC, id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: GetCapturedNotificationByKey :one
SELECT * FROM captured_notifications
WHERE captured_notifications.family_id = $1 AND captured_notifications.user_id = $2
  AND device_id = $3 AND notification_key = $4
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $1 AND user_id = $2);

-- name: DeleteCapturedNotification :execrows
DELETE FROM captured_notifications
WHERE id = $1 AND captured_notifications.family_id = $2 AND captured_notifications.user_id = $3
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $2 AND user_id = $3);

-- name: PurgeNotificationText :execrows
UPDATE captured_notifications
SET title_sealed = NULL, text_sealed = NULL
WHERE id = $1 AND captured_notifications.family_id = $2 AND captured_notifications.user_id = $3
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $2 AND user_id = $3);



-- name: InsertDeletedNotificationKey :one
INSERT INTO deleted_notification_keys (family_id, user_id, membership_generation, device_id, notification_key)
SELECT $1, $2, capture_memberships.membership_generation, $3, $4 FROM capture_memberships WHERE capture_memberships.family_id = $1 AND capture_memberships.user_id = $2
ON CONFLICT (family_id, user_id, device_id, notification_key) DO UPDATE SET membership_generation = EXCLUDED.membership_generation
RETURNING *;

-- name: ListDeletedNotificationKeys :many
SELECT * FROM deleted_notification_keys
WHERE deleted_notification_keys.family_id = $1 AND deleted_notification_keys.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $1 AND user_id = $2)
  AND (sqlc.narg('cursor_deleted_at')::timestamptz IS NULL
       OR deleted_at < @cursor_deleted_at
       OR (deleted_at = @cursor_deleted_at AND device_id < sqlc.narg('cursor_device_id')::text))
ORDER BY deleted_at DESC, device_id DESC
LIMIT sqlc.arg('page_size')::int;

-- name: IsDeletedKey :one
SELECT 1 FROM deleted_notification_keys
WHERE deleted_notification_keys.family_id = $1 AND deleted_notification_keys.user_id = $2 AND device_id = $3 AND notification_key = $4
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $1 AND user_id = $2);

-- name: PruneTombstonesOlderThan1Year :execrows
DELETE FROM deleted_notification_keys
WHERE deleted_notification_keys.family_id = $1 AND deleted_notification_keys.user_id = $2
  AND membership_generation = (SELECT capture_memberships.membership_generation FROM capture_memberships WHERE family_id = $1 AND user_id = $2)
  AND deleted_at < NOW() - INTERVAL '1 year';
