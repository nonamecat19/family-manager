CREATE TABLE capture_memberships (
    family_id UUID NOT NULL,
    user_id UUID NOT NULL,
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0),
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (family_id, user_id)
);

ALTER TABLE captured_notifications ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0);
ALTER TABLE suggestions ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0);
ALTER TABLE capture_settings ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0);
ALTER TABLE prefill_rules ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0);
ALTER TABLE deleted_notification_keys ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0 CHECK (membership_generation >= 0);

CREATE INDEX captured_notifications_member_generation ON captured_notifications (family_id, user_id, membership_generation, received_at DESC, id DESC);
CREATE INDEX suggestions_member_generation ON suggestions (family_id, user_id, membership_generation, status, occurred_at DESC, id DESC);
CREATE INDEX prefill_rules_member_generation ON prefill_rules (family_id, user_id, membership_generation);
CREATE INDEX deleted_notification_keys_member_generation ON deleted_notification_keys (family_id, user_id, membership_generation);
