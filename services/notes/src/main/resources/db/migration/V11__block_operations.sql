ALTER TABLE notes ADD COLUMN title_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN revision_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE note_tombstones
(
    note_id        BIGINT NOT NULL,
    block_id       TEXT   NOT NULL,
    after_block_id TEXT   NOT NULL,

    PRIMARY KEY (note_id, block_id),
    CONSTRAINT fk_note_tombstones_note FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE TABLE note_ops
(
    note_id        BIGINT       NOT NULL,
    user_id        UUID         NOT NULL,
    op_id          VARCHAR(100) NOT NULL,
    block_id       TEXT         NOT NULL,
    base_before    INTEGER,
    revision_after INTEGER,
    conflict_kind  SMALLINT     NOT NULL,
    new_block_id   TEXT         NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),

    PRIMARY KEY (note_id, user_id, op_id),
    CONSTRAINT fk_note_ops_note FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE INDEX idx_note_ops_created_at ON note_ops (created_at);
