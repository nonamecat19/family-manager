CREATE TABLE family_member_event_revisions (
    user_id UUID PRIMARY KEY,
    revision BIGINT NOT NULL CHECK (revision > 0)
);

CREATE TABLE family_event_outbox (
    id UUID PRIMARY KEY,
    subject TEXT NOT NULL,
    payload BYTEA NOT NULL,
    member_user_id UUID,
    revision BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lease_until TIMESTAMPTZ,
    attempts BIGINT NOT NULL DEFAULT 0,
    last_error TEXT,
    published_at TIMESTAMPTZ,
    CHECK ((member_user_id IS NULL) = (revision IS NULL)),
    CHECK (revision IS NULL OR revision > 0)
);

CREATE INDEX family_event_outbox_pending_idx
    ON family_event_outbox (available_at, created_at, id)
    WHERE published_at IS NULL;

CREATE INDEX family_event_outbox_member_order_idx
    ON family_event_outbox (member_user_id, revision)
    WHERE published_at IS NULL AND member_user_id IS NOT NULL;
