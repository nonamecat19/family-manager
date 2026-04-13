CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION search_fold(value TEXT) RETURNS TEXT
    LANGUAGE sql
    IMMUTABLE PARALLEL SAFE AS
$$
SELECT translate(lower(value), 'їґё''’ʼ‘′`´', 'ігe')
$$;

CREATE TABLE note_search
(
    note_id   BIGINT NOT NULL PRIMARY KEY,
    family_id UUID   NOT NULL,
    title     TEXT   NOT NULL,
    body      TEXT   NOT NULL,
    document  TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || body)) STORED,

    CONSTRAINT fk_note_search_note FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE INDEX idx_note_search_title ON note_search USING gin (title gin_trgm_ops);
CREATE INDEX idx_note_search_body ON note_search USING gin (body gin_trgm_ops);
CREATE INDEX idx_note_search_document ON note_search USING gin (document);

CREATE FUNCTION index_note(p_note BIGINT) RETURNS VOID
    LANGUAGE sql AS
$$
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

CREATE FUNCTION index_note_row() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM index_note(NEW.id);
    RETURN NULL;
END
$$;

CREATE FUNCTION index_note_part() RETURNS TRIGGER
    LANGUAGE plpgsql AS
$$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM index_note(OLD.note_id);
    ELSE
        PERFORM index_note(NEW.note_id);
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER notes_search_index
    AFTER INSERT OR UPDATE OF title, content
    ON notes
    FOR EACH ROW
EXECUTE FUNCTION index_note_row();

CREATE TRIGGER note_comments_search_index
    AFTER INSERT OR UPDATE OF body OR DELETE
    ON note_comments
    FOR EACH ROW
EXECUTE FUNCTION index_note_part();

CREATE TRIGGER note_attachments_search_index
    AFTER INSERT OR UPDATE OF file_name, confirmed_at OR DELETE
    ON note_attachments
    FOR EACH ROW
EXECUTE FUNCTION index_note_part();

SELECT index_note(id)
FROM notes
ORDER BY id;
