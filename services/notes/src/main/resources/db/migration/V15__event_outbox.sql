CREATE TABLE note_event_outbox
(
    id           UUID        NOT NULL PRIMARY KEY,
    subject      TEXT        NOT NULL,
    payload      BYTEA       NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts     INTEGER     NOT NULL DEFAULT 0,
    last_error   TEXT,
    published_at TIMESTAMPTZ
);

CREATE INDEX idx_note_event_outbox_pending ON note_event_outbox (available_at, created_at)
    WHERE published_at IS NULL;
