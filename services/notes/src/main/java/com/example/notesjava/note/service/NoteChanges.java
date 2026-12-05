package com.example.notesjava.note.service;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class NoteChanges {

    public static final Duration REMOVALS_REMEMBERED = Duration.ofDays(90);

    private static final int NOTE = 1;

    private static final UUID WHOLE_FAMILY = new UUID(0, 0);

    private final NamedParameterJdbcTemplate jdbc;

    public NoteChanges(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Change(boolean note, long id, long position) {
    }

    public long latest(UUID familyId) {
        return jdbc.queryForObject(
                "SELECT COALESCE(MAX(position), 0) FROM family_change_counters WHERE family_id = :familyId",
                new MapSqlParameterSource().addValue("familyId", familyId, Types.OTHER), Long.class);
    }

    public List<Change> since(UUID familyId, UUID userId, long after, long caughtUp, int limit) {
        return jdbc.query("SELECT c.kind, c.entity_id, c.position FROM note_changes c"
                        + " WHERE c.family_id = :familyId AND c.position > :after"
                        + " AND (c.owner_user_id IS NULL OR c.owner_user_id = :userId"
                        + " OR EXISTS (SELECT 1 FROM note_change_audience a WHERE a.family_id = c.family_id"
                        + " AND a.kind = c.kind AND a.entity_id = c.entity_id"
                        + " AND a.member_user_id IN (:userId, :everyone)"
                        + " AND (a.until_position IS NULL OR a.until_position > :caughtUp)))"
                        + " ORDER BY c.position LIMIT :limit",
                new MapSqlParameterSource()
                        .addValue("familyId", familyId, Types.OTHER)
                        .addValue("userId", userId, Types.OTHER)
                        .addValue("everyone", WHOLE_FAMILY, Types.OTHER)
                        .addValue("after", after)
                        .addValue("caughtUp", caughtUp)
                        .addValue("limit", limit),
                (row, index) -> new Change(row.getInt("kind") == NOTE, row.getLong("entity_id"),
                        row.getLong("position")));
    }

    @Transactional
    public int forgetOldRemovals() {
        int forgotten = jdbc.update("DELETE FROM note_changes c WHERE c.changed_at < :cutoff AND CASE c.kind"
                        + " WHEN 1 THEN NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = c.entity_id)"
                        + " ELSE NOT EXISTS (SELECT 1 FROM \"groups\" g WHERE g.id = c.entity_id) END",
                new MapSqlParameterSource("cutoff", Timestamp.from(Instant.now().minus(REMOVALS_REMEMBERED))));
        jdbc.update("DELETE FROM note_change_audience a WHERE NOT EXISTS (SELECT 1 FROM note_changes c"
                        + " WHERE c.family_id = a.family_id AND c.kind = a.kind AND c.entity_id = a.entity_id)",
                new MapSqlParameterSource());
        return forgotten;
    }
}
