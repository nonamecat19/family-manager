CREATE TABLE family_change_counters
(
    family_id UUID   NOT NULL PRIMARY KEY,
    position  BIGINT NOT NULL
);

CREATE TABLE note_changes
(
    family_id     UUID        NOT NULL,
    kind          SMALLINT    NOT NULL,
    entity_id     BIGINT      NOT NULL,
    owner_user_id UUID,
    position      BIGINT      NOT NULL,
    changed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (family_id, kind, entity_id)
);

CREATE INDEX idx_note_changes_position ON note_changes (family_id, position);

CREATE TABLE note_change_audience
(
    family_id      UUID     NOT NULL,
    kind           SMALLINT NOT NULL,
    entity_id      BIGINT   NOT NULL,
    member_user_id UUID     NOT NULL,
    until_position BIGINT,

    PRIMARY KEY (family_id, kind, entity_id, member_user_id)
);

CREATE FUNCTION record_change(p_family UUID, p_kind SMALLINT, p_entity BIGINT, p_owner UUID) RETURNS VOID
    LANGUAGE plpgsql AS
$$
DECLARE
    v_position BIGINT;
    v_audience UUID[];
BEGIN
    INSERT INTO family_change_counters AS counter (family_id, position)
    VALUES (p_family, 1)
    ON CONFLICT (family_id) DO UPDATE SET position = counter.position + 1
    RETURNING position INTO v_position;

    INSERT INTO note_changes (family_id, kind, entity_id, owner_user_id, position)
    VALUES (p_family, p_kind, p_entity, p_owner, v_position)
    ON CONFLICT (family_id, kind, entity_id)
        DO UPDATE SET owner_user_id = excluded.owner_user_id, position = excluded.position, changed_at = now();

    SELECT COALESCE(array_agg(DISTINCT COALESCE(share.member_user_id, '00000000-0000-0000-0000-000000000000')), '{}')
    INTO v_audience
    FROM shares share
    WHERE share.family_id = p_family
      AND CASE
              WHEN p_kind = 2 THEN share.notebook_id = p_entity
                  AND EXISTS (SELECT 1 FROM "groups" g WHERE g.id = p_entity)
              ELSE EXISTS (SELECT 1
                           FROM notes note
                                    LEFT JOIN "groups" g ON g.id = note.group_id
                           WHERE note.id = p_entity
                             AND note.deleted_at IS NULL
                             AND (share.note_id = note.id
                               OR (share.notebook_id = g.id
                                   AND (g.owner_user_id = note.owner_user_id OR (g.home AND share.subject = 2)))))
        END;

    INSERT INTO note_change_audience (family_id, kind, entity_id, member_user_id)
    SELECT p_family, p_kind, p_entity, member
    FROM unnest(v_audience) AS member
    ON CONFLICT (family_id, kind, entity_id, member_user_id) DO UPDATE SET until_position = NULL;

    UPDATE note_change_audience
    SET until_position = v_position
    WHERE family_id = p_family
      AND kind = p_kind
      AND entity_id = p_entity
      AND until_position IS NULL
      AND member_user_id <> ALL (v_audience);
END
$$;

CREATE FUNCTION record_note_row_change() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
DECLARE
    v_row notes%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := OLD;
    ELSE
        v_row := NEW;
    END IF;
    PERFORM record_change(v_row.family_id, 1::SMALLINT, v_row.id, v_row.owner_user_id);
    RETURN NULL;
END
$$;

CREATE FUNCTION record_notebook_row_change() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
DECLARE
    v_row "groups"%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := OLD;
    ELSE
        v_row := NEW;
    END IF;
    PERFORM record_change(v_row.family_id, 2::SMALLINT, v_row.id, v_row.owner_user_id);
    RETURN NULL;
END
$$;

CREATE FUNCTION record_share_change() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
DECLARE
    v_row shares%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := OLD;
    ELSE
        v_row := NEW;
    END IF;
    PERFORM record_change(note.family_id, 1::SMALLINT, note.id, note.owner_user_id)
    FROM notes note
    WHERE note.family_id = v_row.family_id
      AND (note.id = v_row.note_id OR note.group_id = v_row.notebook_id)
    ORDER BY note.id;
    PERFORM record_change(g.family_id, 2::SMALLINT, g.id, g.owner_user_id)
    FROM "groups" g
    WHERE g.family_id = v_row.family_id
      AND g.id = v_row.notebook_id;
    RETURN NULL;
END
$$;

CREATE FUNCTION record_star_change() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
DECLARE
    v_note BIGINT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_note := OLD.note_id;
    ELSE
        v_note := NEW.note_id;
    END IF;
    PERFORM record_change(note.family_id, 1::SMALLINT, note.id, note.owner_user_id)
    FROM notes note
    WHERE note.id = v_note;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER notes_change_feed
    AFTER INSERT OR UPDATE OR DELETE
    ON notes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION record_note_row_change();

CREATE CONSTRAINT TRIGGER groups_change_feed
    AFTER INSERT OR UPDATE OR DELETE
    ON "groups"
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION record_notebook_row_change();

CREATE CONSTRAINT TRIGGER shares_change_feed
    AFTER INSERT OR UPDATE OR DELETE
    ON shares
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION record_share_change();

CREATE CONSTRAINT TRIGGER note_stars_change_feed
    AFTER INSERT OR DELETE
    ON note_stars
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION record_star_change();

SELECT record_change(family_id, 2::SMALLINT, id, owner_user_id)
FROM "groups"
ORDER BY id;

SELECT record_change(family_id, 1::SMALLINT, id, owner_user_id)
FROM notes
ORDER BY id;
