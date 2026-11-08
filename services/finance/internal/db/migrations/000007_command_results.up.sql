CREATE TABLE IF NOT EXISTS command_results (
    family_id    UUID NOT NULL,
    user_id      UUID NOT NULL,
    rpc          TEXT NOT NULL,
    key          TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    response     BYTEA NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (family_id, user_id, rpc, key)
);

CREATE INDEX IF NOT EXISTS idx_command_results_expires_at
    ON command_results (expires_at);
