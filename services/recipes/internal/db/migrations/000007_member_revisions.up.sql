CREATE TABLE IF NOT EXISTS recipe_member_revisions (
    family_id UUID NOT NULL,
    user_id UUID NOT NULL,
    revision BIGINT NOT NULL CHECK (revision > 0),
    removed BOOLEAN NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (family_id, user_id)
);
