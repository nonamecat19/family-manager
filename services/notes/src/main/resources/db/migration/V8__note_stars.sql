CREATE TABLE note_stars
(
    note_id    BIGINT      NOT NULL,
    user_id    UUID        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (note_id, user_id),
    CONSTRAINT fk_note_stars_note FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE INDEX idx_note_stars_user ON note_stars (user_id, note_id);

INSERT INTO note_stars (note_id, user_id)
SELECT id, owner_user_id
FROM notes
WHERE starred AND owner_user_id IS NOT NULL;
