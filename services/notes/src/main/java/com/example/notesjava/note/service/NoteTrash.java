package com.example.notesjava.note.service;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;

@Service
public class NoteTrash {

    public static final Duration RETENTION = Duration.ofDays(30);

    private final NamedParameterJdbcTemplate jdbc;

    public NoteTrash(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public static Instant cutoff() {
        return Instant.now().minus(RETENTION);
    }

    @Transactional
    public void purge(Long noteId) {
        MapSqlParameterSource params = new MapSqlParameterSource("id", noteId);
        jdbc.update("UPDATE notes SET parent_id = NULL WHERE parent_id = :id", params);
        jdbc.update("DELETE FROM notes WHERE id = :id AND deleted_at IS NOT NULL", params);
    }

    @Transactional
    public int purgeExpired() {
        MapSqlParameterSource params = new MapSqlParameterSource("cutoff", Timestamp.from(cutoff()));
        jdbc.update("UPDATE notes SET parent_id = NULL"
                + " WHERE parent_id IN (SELECT id FROM notes WHERE deleted_at <= :cutoff)", params);
        return jdbc.update("DELETE FROM notes WHERE deleted_at <= :cutoff", params);
    }
}
