CREATE TABLE finance_event_outbox_sequences (
    family_id UUID PRIMARY KEY,
    sequence_id BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE finance_event_outbox (
    sequence_id BIGINT NOT NULL,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL,
    subject TEXT NOT NULL CHECK (length(btrim(subject)) > 0),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lease_until TIMESTAMPTZ,
    attempts BIGINT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    published_at TIMESTAMPTZ,
    UNIQUE (family_id, sequence_id)
);

CREATE INDEX finance_event_outbox_pending_idx
    ON finance_event_outbox (family_id, sequence_id)
    WHERE published_at IS NULL;
