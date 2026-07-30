CREATE TABLE membership_states (
    family_id UUID NOT NULL,
    user_id UUID NOT NULL,
    revision BIGINT NOT NULL DEFAULT 0,
    generation BIGINT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (family_id, user_id)
);

ALTER TABLE known_members ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
ALTER TABLE task_assignees ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
ALTER TABLE task_reminders ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
ALTER TABLE digest_sends ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
ALTER TABLE google_connections ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
ALTER TABLE calendar_links ADD COLUMN membership_generation BIGINT NOT NULL DEFAULT 0;
