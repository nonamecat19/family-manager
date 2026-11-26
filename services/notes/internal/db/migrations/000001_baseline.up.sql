DO $baseline$
DECLARE
    notes_tables CONSTANT text[] := ARRAY[
        'family_change_counters', 'family_homes', 'groups', 'note_activity', 'note_attachments',
        'note_change_audience', 'note_changes', 'note_comments', 'note_event_outbox', 'note_ops',
        'note_search', 'note_stars', 'note_tombstones', 'note_versions',
        'notes', 'notes_member_revisions', 'shares'
    ];
    present text[];
    missing text[];
    failed bigint;
    mismatched text;
    saved_search_path text;
BEGIN
    IF to_regclass('public.flyway_schema_history') IS NULL THEN
        SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), '{}') INTO present
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND c.relname <> 'schema_migrations';
        IF cardinality(present) > 0 THEN
            RAISE EXCEPTION 'notes baseline: the database has tables % but no flyway_schema_history; it is neither empty nor at Flyway V17, so the baseline will not touch it', present;
        END IF;

        saved_search_path := current_setting('search_path');
        PERFORM set_config('check_function_bodies', 'false', true);
        PERFORM set_config('search_path', 'public', true);
        EXECUTE $schema$
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE FUNCTION index_note(p_note bigint) RETURNS void
    LANGUAGE sql
    AS $$
INSERT INTO note_search (note_id, family_id, title, body)
SELECT note.id,
       note.family_id,
       search_fold(note.title),
       search_fold(left(concat_ws(' ',
                                  note.content,
                                  (SELECT string_agg(comment.body, ' ' ORDER BY comment.id)
                                   FROM note_comments comment
                                   WHERE comment.note_id = note.id),
                                  (SELECT string_agg(attachment.file_name, ' ' ORDER BY attachment.id)
                                   FROM note_attachments attachment
                                   WHERE attachment.note_id = note.id
                                     AND attachment.confirmed_at IS NOT NULL)), 200000))
FROM notes note
WHERE note.id = p_note
ON CONFLICT (note_id) DO UPDATE SET title = excluded.title, body = excluded.body
$$;

CREATE FUNCTION index_note_part() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM index_note(OLD.note_id);
    ELSE
        PERFORM index_note(NEW.note_id);
    END IF;
    RETURN NULL;
END
$$;

CREATE FUNCTION index_note_row() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM index_note(NEW.id);
    RETURN NULL;
END
$$;

CREATE FUNCTION record_change(p_family uuid, p_kind smallint, p_entity bigint, p_owner uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION record_note_row_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION record_notebook_row_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION record_share_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION record_star_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION search_fold(value text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $$
SELECT translate(lower(value), 'їґё''’ʼ‘′`´', 'ігe')
$$;

CREATE TABLE family_change_counters (
    family_id uuid NOT NULL,
    "position" bigint NOT NULL
);

CREATE TABLE family_homes (
    family_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE groups (
    id bigint NOT NULL,
    title character varying(255) NOT NULL,
    color character varying(32) NOT NULL,
    version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    family_id uuid NOT NULL,
    owner_user_id uuid,
    home boolean DEFAULT false NOT NULL
);

ALTER TABLE groups ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME groups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE note_activity (
    id bigint NOT NULL,
    family_id uuid NOT NULL,
    note_id bigint NOT NULL,
    actor_user_id uuid NOT NULL,
    kind smallint NOT NULL,
    detail text DEFAULT ''::text NOT NULL,
    version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

ALTER TABLE note_activity ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME note_activity_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE note_attachments (
    id bigint NOT NULL,
    family_id uuid NOT NULL,
    note_id bigint,
    uploaded_by_user_id uuid NOT NULL,
    file_name character varying(255) NOT NULL,
    content_type character varying(100) NOT NULL,
    size_bytes integer NOT NULL,
    object_key character varying(300) NOT NULL,
    upload_key character varying(300),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    client_upload_id character varying(64)
);

ALTER TABLE note_attachments ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME note_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE note_change_audience (
    family_id uuid NOT NULL,
    kind smallint NOT NULL,
    entity_id bigint NOT NULL,
    member_user_id uuid NOT NULL,
    until_position bigint
);

CREATE TABLE note_changes (
    family_id uuid NOT NULL,
    kind smallint NOT NULL,
    entity_id bigint NOT NULL,
    owner_user_id uuid,
    "position" bigint NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE note_comments (
    id bigint NOT NULL,
    family_id uuid NOT NULL,
    note_id bigint NOT NULL,
    author_user_id uuid NOT NULL,
    body text NOT NULL,
    resolved boolean DEFAULT false NOT NULL,
    version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

ALTER TABLE note_comments ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME note_comments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE note_event_outbox (
    id uuid NOT NULL,
    subject text NOT NULL,
    payload bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    published_at timestamp with time zone
);

CREATE TABLE note_ops (
    note_id bigint NOT NULL,
    user_id uuid NOT NULL,
    op_id character varying(100) NOT NULL,
    block_id text NOT NULL,
    base_before integer,
    revision_after integer,
    conflict_kind smallint NOT NULL,
    new_block_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE note_search (
    note_id bigint NOT NULL,
    family_id uuid NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    document tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, ((title || ' '::text) || body))) STORED
);

CREATE TABLE note_stars (
    note_id bigint NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE note_tombstones (
    note_id bigint NOT NULL,
    block_id text NOT NULL,
    after_block_id text NOT NULL
);

CREATE TABLE note_versions (
    id bigint NOT NULL,
    family_id uuid NOT NULL,
    note_id bigint NOT NULL,
    author_user_id uuid,
    editor_user_id uuid,
    title character varying(255) NOT NULL,
    blocks text NOT NULL,
    created_at timestamp with time zone NOT NULL
);

ALTER TABLE note_versions ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME note_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE notes (
    id bigint NOT NULL,
    title character varying(255) NOT NULL,
    content text,
    status character varying(32) NOT NULL,
    priority character varying(32) NOT NULL,
    parent_id bigint,
    group_id bigint,
    version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    family_id uuid NOT NULL,
    owner_user_id uuid,
    starred boolean DEFAULT false NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    blocks text,
    deleted_at timestamp with time zone,
    last_edited_by_user_id uuid,
    client_id character varying(200),
    title_revision integer DEFAULT 0 NOT NULL,
    revision_seq integer DEFAULT 0 NOT NULL
);

ALTER TABLE notes ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME notes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE notes_member_revisions (
    family_id uuid NOT NULL,
    user_id uuid NOT NULL,
    revision bigint NOT NULL,
    removed boolean NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE shares (
    id bigint NOT NULL,
    family_id uuid NOT NULL,
    note_id bigint,
    notebook_id bigint,
    subject smallint NOT NULL,
    member_user_id uuid,
    permission smallint NOT NULL,
    granted_by_user_id uuid NOT NULL,
    version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_shares_one_target CHECK (((note_id IS NULL) <> (notebook_id IS NULL))),
    CONSTRAINT ck_shares_permission CHECK ((permission = ANY (ARRAY[1, 2]))),
    CONSTRAINT ck_shares_subject CHECK ((((subject = 1) AND (member_user_id IS NOT NULL)) OR ((subject = 2) AND (member_user_id IS NULL))))
);

ALTER TABLE shares ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME shares_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY family_change_counters
    ADD CONSTRAINT family_change_counters_pkey PRIMARY KEY (family_id);

ALTER TABLE ONLY family_homes
    ADD CONSTRAINT family_homes_pkey PRIMARY KEY (family_id);

ALTER TABLE ONLY groups
    ADD CONSTRAINT groups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note_activity
    ADD CONSTRAINT note_activity_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note_attachments
    ADD CONSTRAINT note_attachments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note_change_audience
    ADD CONSTRAINT note_change_audience_pkey PRIMARY KEY (family_id, kind, entity_id, member_user_id);

ALTER TABLE ONLY note_changes
    ADD CONSTRAINT note_changes_pkey PRIMARY KEY (family_id, kind, entity_id);

ALTER TABLE ONLY note_comments
    ADD CONSTRAINT note_comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note_event_outbox
    ADD CONSTRAINT note_event_outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note_ops
    ADD CONSTRAINT note_ops_pkey PRIMARY KEY (note_id, user_id, op_id);

ALTER TABLE ONLY note_search
    ADD CONSTRAINT note_search_pkey PRIMARY KEY (note_id);

ALTER TABLE ONLY note_stars
    ADD CONSTRAINT note_stars_pkey PRIMARY KEY (note_id, user_id);

ALTER TABLE ONLY note_tombstones
    ADD CONSTRAINT note_tombstones_pkey PRIMARY KEY (note_id, block_id);

ALTER TABLE ONLY note_versions
    ADD CONSTRAINT note_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY notes_member_revisions
    ADD CONSTRAINT notes_member_revisions_pkey PRIMARY KEY (family_id, user_id);

ALTER TABLE ONLY notes
    ADD CONSTRAINT notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY shares
    ADD CONSTRAINT shares_pkey PRIMARY KEY (id);

CREATE INDEX idx_groups_family_id ON groups USING btree (family_id);

CREATE INDEX idx_groups_owner ON groups USING btree (family_id, owner_user_id);

CREATE INDEX idx_note_activity_note ON note_activity USING btree (note_id, family_id, created_at DESC);

CREATE INDEX idx_note_attachments_note ON note_attachments USING btree (note_id);

CREATE INDEX idx_note_changes_position ON note_changes USING btree (family_id, "position");

CREATE INDEX idx_note_comments_note ON note_comments USING btree (note_id, family_id, created_at);

CREATE INDEX idx_note_event_outbox_pending ON note_event_outbox USING btree (available_at, created_at) WHERE (published_at IS NULL);

CREATE INDEX idx_note_ops_created_at ON note_ops USING btree (created_at);

CREATE INDEX idx_note_search_body ON note_search USING gin (body gin_trgm_ops);

CREATE INDEX idx_note_search_document ON note_search USING gin (document);

CREATE INDEX idx_note_search_title ON note_search USING gin (title gin_trgm_ops);

CREATE INDEX idx_note_stars_user ON note_stars USING btree (user_id, note_id);

CREATE INDEX idx_note_versions_created_at ON note_versions USING btree (created_at);

CREATE INDEX idx_note_versions_note ON note_versions USING btree (note_id, id DESC);

CREATE INDEX idx_notes_archived ON notes USING btree (family_id, archived);

CREATE INDEX idx_notes_deleted_at ON notes USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);

CREATE INDEX idx_notes_family_id ON notes USING btree (family_id, updated_at DESC);

CREATE INDEX idx_notes_group_id ON notes USING btree (family_id, group_id);

CREATE INDEX idx_notes_owner ON notes USING btree (family_id, owner_user_id, updated_at DESC);

CREATE INDEX idx_notes_parent_id ON notes USING btree (parent_id);

CREATE INDEX idx_notes_starred ON notes USING btree (family_id, starred);

CREATE INDEX idx_notes_status ON notes USING btree (family_id, status);

CREATE INDEX idx_shares_member ON shares USING btree (family_id, member_user_id);

CREATE INDEX idx_shares_note ON shares USING btree (note_id) WHERE (note_id IS NOT NULL);

CREATE INDEX idx_shares_notebook ON shares USING btree (notebook_id) WHERE (notebook_id IS NOT NULL);

CREATE UNIQUE INDEX uq_note_attachments_pending_client_upload ON note_attachments USING btree (family_id, uploaded_by_user_id, note_id, client_upload_id) WHERE ((confirmed_at IS NULL) AND (client_upload_id IS NOT NULL));

CREATE UNIQUE INDEX uq_notes_client_id ON notes USING btree (family_id, owner_user_id, client_id) WHERE (client_id IS NOT NULL);

CREATE UNIQUE INDEX uq_shares_note_family ON shares USING btree (note_id) WHERE ((note_id IS NOT NULL) AND (subject = 2));

CREATE UNIQUE INDEX uq_shares_note_member ON shares USING btree (note_id, member_user_id) WHERE ((note_id IS NOT NULL) AND (subject = 1));

CREATE UNIQUE INDEX uq_shares_notebook_family ON shares USING btree (notebook_id) WHERE ((notebook_id IS NOT NULL) AND (subject = 2));

CREATE UNIQUE INDEX uq_shares_notebook_member ON shares USING btree (notebook_id, member_user_id) WHERE ((notebook_id IS NOT NULL) AND (subject = 1));

CREATE CONSTRAINT TRIGGER groups_change_feed AFTER INSERT OR DELETE OR UPDATE ON groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION record_notebook_row_change();

CREATE TRIGGER note_attachments_search_index AFTER INSERT OR DELETE OR UPDATE OF file_name, confirmed_at ON note_attachments FOR EACH ROW EXECUTE FUNCTION index_note_part();

CREATE TRIGGER note_comments_search_index AFTER INSERT OR DELETE OR UPDATE OF body ON note_comments FOR EACH ROW EXECUTE FUNCTION index_note_part();

CREATE CONSTRAINT TRIGGER note_stars_change_feed AFTER INSERT OR DELETE ON note_stars DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION record_star_change();

CREATE CONSTRAINT TRIGGER notes_change_feed AFTER INSERT OR DELETE OR UPDATE ON notes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION record_note_row_change();

CREATE TRIGGER notes_search_index AFTER INSERT OR UPDATE OF title, content ON notes FOR EACH ROW EXECUTE FUNCTION index_note_row();

CREATE CONSTRAINT TRIGGER shares_change_feed AFTER INSERT OR DELETE OR UPDATE ON shares DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION record_share_change();

ALTER TABLE ONLY note_activity
    ADD CONSTRAINT fk_note_activity_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_attachments
    ADD CONSTRAINT fk_note_attachments_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE SET NULL;

ALTER TABLE ONLY note_comments
    ADD CONSTRAINT fk_note_comments_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_ops
    ADD CONSTRAINT fk_note_ops_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_search
    ADD CONSTRAINT fk_note_search_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_stars
    ADD CONSTRAINT fk_note_stars_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_tombstones
    ADD CONSTRAINT fk_note_tombstones_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_versions
    ADD CONSTRAINT fk_note_versions_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY notes
    ADD CONSTRAINT fk_notes_group FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE SET NULL;

ALTER TABLE ONLY notes
    ADD CONSTRAINT fk_notes_parent FOREIGN KEY (parent_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY shares
    ADD CONSTRAINT fk_shares_note FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE;

ALTER TABLE ONLY shares
    ADD CONSTRAINT fk_shares_notebook FOREIGN KEY (notebook_id) REFERENCES groups(id) ON DELETE CASCADE;
$schema$;
        PERFORM set_config('search_path', saved_search_path, true);
        RETURN;
    END IF;

    SELECT count(*) FILTER (WHERE NOT success) INTO failed
    FROM public.flyway_schema_history;

    WITH expected (version, script, checksum) AS (
        VALUES
            ('1', 'V1__create_notes_schema.sql', 5552664),
            ('2', 'V2__scope_by_family.sql', 1930428912),
            ('3', 'V3__notes_v1_contract.sql', 664073577),
            ('4', 'V4__comments_and_activity.sql', 1368962466),
            ('5', 'V5__sharing.sql', 443966307),
            ('6', 'V6__note_trash.sql', -1710316756),
            ('7', 'V7__note_versions.sql', -1369861227),
            ('8', 'V8__note_stars.sql', 1826624080),
            ('9', 'V9__note_client_id.sql', -634853677),
            ('10', 'V10__home_notebook.sql', 447799592),
            ('11', 'V11__block_operations.sql', -956055730),
            ('12', 'V12__change_feed.sql', 1793400391),
            ('13', 'V13__attachments.sql', -411932707),
            ('14', 'V14__search.sql', -1940975527),
            ('15', 'V15__event_outbox.sql', -514602605),
            ('16', 'V16__member_revisions.sql', -2029756850),
            ('17', 'V17__attachment_client_upload_id.sql', -1585581367)
    ),
    recorded AS (
        SELECT version, script, checksum, type, success
        FROM public.flyway_schema_history
        WHERE NOT (version IS NULL AND type = 'SCHEMA')
    )
    SELECT string_agg(coalesce(recorded.script, expected.script), ', ' ORDER BY coalesce(recorded.script, expected.script))
    INTO mismatched
    FROM recorded
    FULL JOIN expected ON expected.version = recorded.version
    WHERE recorded.version IS NULL
       OR expected.version IS NULL
       OR recorded.script IS DISTINCT FROM expected.script
       OR recorded.checksum IS DISTINCT FROM expected.checksum
       OR recorded.type IS DISTINCT FROM 'SQL'
       OR NOT recorded.success;

    IF mismatched IS NOT NULL OR failed > 0 THEN
        RAISE EXCEPTION 'notes baseline: flyway_schema_history is not a clean V17 (% failed, differing: %); migrate with the Java service to exactly V17, or make the baseline follow the newer Flyway version first',
            failed, mismatched;
    END IF;

    SELECT array_agg(t ORDER BY t) INTO missing
    FROM unnest(notes_tables) AS t
    WHERE to_regclass(format('public.%I', t)) IS NULL;
    IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'notes baseline: flyway_schema_history is at V17 but tables % are missing; the schema was changed outside Flyway', missing;
    END IF;
END
$baseline$;
