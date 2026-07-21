ALTER TABLE notes ADD COLUMN client_id VARCHAR(200);

CREATE UNIQUE INDEX uq_notes_client_id ON notes (family_id, owner_user_id, client_id) WHERE client_id IS NOT NULL;
