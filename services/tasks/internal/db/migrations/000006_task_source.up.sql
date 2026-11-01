ALTER TABLE tasks ADD COLUMN IF NOT EXISTS source_note_id TEXT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS source_block_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS tasks_source_block
    ON tasks (family_id, created_by_user_id, source_note_id, source_block_id)
    WHERE source_note_id IS NOT NULL AND source_block_id IS NOT NULL;
