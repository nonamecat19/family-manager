ALTER TABLE note_attachments ADD COLUMN client_upload_id VARCHAR(64);

CREATE UNIQUE INDEX uq_note_attachments_pending_client_upload
    ON note_attachments (family_id, uploaded_by_user_id, note_id, client_upload_id)
    WHERE confirmed_at IS NULL AND client_upload_id IS NOT NULL;
