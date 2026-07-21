ALTER TABLE notes ADD COLUMN deleted_at TIMESTAMPTZ;

CREATE INDEX idx_notes_deleted_at ON notes (deleted_at) WHERE deleted_at IS NOT NULL;
