CREATE TABLE IF NOT EXISTS idempotency_keys (
    family_id       UUID NOT NULL,
    key             TEXT NOT NULL,
    operation       TEXT NOT NULL,
    request_hash    TEXT NOT NULL,
    response_body   BYTEA NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (family_id, key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires
    ON idempotency_keys (created_at)
    WHERE created_at < NOW() - INTERVAL '30 days';