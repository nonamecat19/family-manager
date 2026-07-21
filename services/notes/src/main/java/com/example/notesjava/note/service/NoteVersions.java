package com.example.notesjava.note.service;

import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.rpc.BlockCodec;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class NoteVersions {

    public static final Duration INTERVAL = Duration.ofMinutes(10);
    public static final Duration RETENTION = Duration.ofDays(90);
    public static final int ALWAYS_KEPT = 20;

    private static final String COLUMNS = "id, note_id, author_user_id, editor_user_id, title, blocks, created_at";

    private static final RowMapper<Version> MAPPER = (rs, row) -> new Version(
            rs.getLong("id"),
            rs.getLong("note_id"),
            rs.getObject("author_user_id", UUID.class),
            rs.getObject("editor_user_id", UUID.class),
            rs.getString("title"),
            rs.getString("blocks"),
            rs.getTimestamp("created_at").toInstant());

    private final NamedParameterJdbcTemplate jdbc;

    public NoteVersions(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Version(long id, long noteId, UUID authorUserId, UUID editorUserId, String title, String blocks,
                          Instant createdAt) {
    }

    public void beforeEdit(Note note, UUID editor) {
        Optional<Version> latest = page(note.getId(), Long.MAX_VALUE, 1).stream().findFirst();
        boolean recent = latest
                .filter(version -> editor != null && editor.equals(version.editorUserId()))
                .filter(version -> version.createdAt().isAfter(Instant.now().minus(INTERVAL)))
                .isPresent();
        if (!recent) {
            store(note, editor, latest);
        }
    }

    public void beforeReplace(Note note, UUID editor) {
        store(note, editor, page(note.getId(), Long.MAX_VALUE, 1).stream().findFirst());
    }

    public List<Version> page(Long noteId, long beforeId, int limit) {
        return jdbc.query("SELECT " + COLUMNS + " FROM note_versions WHERE note_id = :noteId AND id < :beforeId"
                        + " ORDER BY id DESC LIMIT :limit",
                new MapSqlParameterSource()
                        .addValue("noteId", noteId)
                        .addValue("beforeId", beforeId)
                        .addValue("limit", limit),
                MAPPER);
    }

    public Optional<Version> find(Long noteId, Long versionId) {
        return jdbc.query("SELECT " + COLUMNS + " FROM note_versions WHERE note_id = :noteId AND id = :id",
                new MapSqlParameterSource().addValue("noteId", noteId).addValue("id", versionId),
                MAPPER).stream().findFirst();
    }

    @Transactional
    public int prune() {
        return jdbc.update("DELETE FROM note_versions v WHERE v.created_at < :cutoff AND v.id NOT IN ("
                        + "SELECT w.id FROM note_versions w WHERE w.note_id = v.note_id ORDER BY w.id DESC LIMIT :kept)",
                new MapSqlParameterSource()
                        .addValue("cutoff", Timestamp.from(Instant.now().minus(RETENTION)))
                        .addValue("kept", ALWAYS_KEPT));
    }

    private void store(Note note, UUID editor, Optional<Version> latest) {
        String blocks = BlockCodec.encode(BlockCodec.decode(note.getBlocks(), note.getContent()));
        if (latest.filter(version -> version.title().equals(note.getTitle()) && version.blocks().equals(blocks))
                .isPresent()) {
            return;
        }
        UUID author = note.getLastEditedByUserId() == null ? note.getOwnerUserId() : note.getLastEditedByUserId();
        jdbc.update("INSERT INTO note_versions (family_id, note_id, author_user_id, editor_user_id, title, blocks,"
                        + " created_at) VALUES (:familyId, :noteId, :author, :editor, :title, :blocks, now())",
                new MapSqlParameterSource()
                        .addValue("familyId", note.getFamilyId(), Types.OTHER)
                        .addValue("noteId", note.getId())
                        .addValue("author", author, Types.OTHER)
                        .addValue("editor", editor, Types.OTHER)
                        .addValue("title", note.getTitle())
                        .addValue("blocks", blocks));
    }
}
