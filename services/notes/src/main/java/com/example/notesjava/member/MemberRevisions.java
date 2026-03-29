package com.example.notesjava.member;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Types;
import java.util.List;
import java.util.UUID;

@Service
public class MemberRevisions {

    private final NamedParameterJdbcTemplate jdbc;

    public MemberRevisions(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean ended(UUID familyId, UUID userId, long generation) {
        List<Boolean> rows = jdbc.query("SELECT removed AND revision > :generation FROM notes_member_revisions"
                        + " WHERE family_id = :family AND user_id = :user",
                member(familyId, userId).addValue("generation", generation),
                (row, index) -> row.getBoolean(1));
        return !rows.isEmpty() && rows.getFirst();
    }

    @Transactional
    public boolean joined(UUID familyId, UUID userId, long revision) {
        return apply(familyId, userId, revision, false);
    }

    @Transactional
    public boolean removed(UUID familyId, UUID userId, long revision) {
        return apply(familyId, userId, revision, true);
    }

    private boolean apply(UUID familyId, UUID userId, long revision, boolean removed) {
        return jdbc.update("INSERT INTO notes_member_revisions (family_id, user_id, revision, removed)"
                        + " VALUES (:family, :user, :revision, :removed)"
                        + " ON CONFLICT (family_id, user_id) DO UPDATE"
                        + " SET revision = EXCLUDED.revision, removed = EXCLUDED.removed, applied_at = now()"
                        + " WHERE notes_member_revisions.revision < EXCLUDED.revision",
                member(familyId, userId)
                        .addValue("revision", revision)
                        .addValue("removed", removed)) > 0;
    }

    static MapSqlParameterSource member(UUID familyId, UUID userId) {
        return new MapSqlParameterSource()
                .addValue("family", familyId, Types.OTHER)
                .addValue("user", userId, Types.OTHER);
    }
}
