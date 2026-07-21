package com.example.notesjava.note.service;

import com.example.notesjava.note.domain.Note;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Types;
import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

@Service
public class NoteStars {

    private final NamedParameterJdbcTemplate jdbc;

    public NoteStars(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public void set(Note note, UUID userId, boolean starred) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("noteId", note.getId())
                .addValue("userId", userId, Types.OTHER)
                .addValue("starred", starred);
        jdbc.update(starred
                ? "INSERT INTO note_stars (note_id, user_id) VALUES (:noteId, :userId) ON CONFLICT DO NOTHING"
                : "DELETE FROM note_stars WHERE note_id = :noteId AND user_id = :userId", params);
        if (userId.equals(note.getOwnerUserId())) {
            jdbc.update("UPDATE notes SET starred = :starred WHERE id = :noteId", params);
        }
    }

    public Set<Long> among(UUID userId, Collection<Long> noteIds) {
        if (userId == null || noteIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList(
                "SELECT note_id FROM note_stars WHERE user_id = :userId AND note_id IN (:noteIds)",
                new MapSqlParameterSource()
                        .addValue("userId", userId, Types.OTHER)
                        .addValue("noteIds", noteIds),
                Long.class));
    }
}
