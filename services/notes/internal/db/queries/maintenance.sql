-- name: DetachChildrenOfExpiredNotes :exec
UPDATE notes SET parent_id = NULL
WHERE parent_id IN (SELECT expired.id FROM notes expired WHERE expired.deleted_at <= sqlc.arg(cutoff));

-- name: PurgeExpiredNotes :execrows
DELETE FROM notes WHERE deleted_at <= sqlc.arg(cutoff);

-- name: PruneNoteVersions :execrows
DELETE FROM note_versions v
WHERE v.created_at < sqlc.arg(cutoff)
  AND v.id NOT IN (
      SELECT w.id FROM note_versions w
      WHERE w.note_id = v.note_id
      ORDER BY w.id DESC
      LIMIT sqlc.arg(kept)::integer
  );

-- name: ForgetOldNoteOperations :execrows
DELETE FROM note_ops WHERE created_at < sqlc.arg(cutoff);

-- name: ForgetOldRemovals :execrows
DELETE FROM note_changes c
WHERE c.changed_at < sqlc.arg(cutoff)
  AND CASE c.kind
      WHEN 1 THEN NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = c.entity_id)
      ELSE NOT EXISTS (SELECT 1 FROM "groups" g WHERE g.id = c.entity_id)
  END;

-- name: ForgetOrphanedChangeAudience :exec
DELETE FROM note_change_audience a
WHERE NOT EXISTS (
    SELECT 1 FROM note_changes c
    WHERE c.family_id = a.family_id AND c.kind = a.kind AND c.entity_id = a.entity_id
);

-- name: PruneNoteEvents :execrows
DELETE FROM note_event_outbox
WHERE published_at < now() - INTERVAL '7 days'
   OR created_at < now() - INTERVAL '30 days';

-- name: ListDeadAttachments :many
SELECT id, object_key, upload_key
FROM note_attachments
WHERE note_id IS NULL OR (confirmed_at IS NULL AND created_at < sqlc.arg(cutoff));

-- name: DeleteAttachmentRow :exec
DELETE FROM note_attachments WHERE id = sqlc.arg(id);

-- name: ListFinishedUploads :many
SELECT id, upload_key
FROM note_attachments
WHERE confirmed_at IS NOT NULL AND upload_key IS NOT NULL AND created_at < sqlc.arg(cutoff);

-- name: ClearAttachmentUploadKey :exec
UPDATE note_attachments SET upload_key = NULL WHERE id = sqlc.arg(id);
