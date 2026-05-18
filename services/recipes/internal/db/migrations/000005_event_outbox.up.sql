CREATE TABLE recipe_event_outbox (
    sequence_id BIGSERIAL UNIQUE NOT NULL,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL,
    subject TEXT NOT NULL CHECK (length(btrim(subject)) > 0),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    published_at TIMESTAMPTZ
);

CREATE INDEX recipe_event_outbox_pending ON recipe_event_outbox (family_id, sequence_id)
    WHERE published_at IS NULL;
