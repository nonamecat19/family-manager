package com.example.notesjava.support;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class ChangeFeedMigrationIT extends AbstractIntegrationTest {

    @Test
    void notesThatPredateTheFeedGetAPositionAndAnAudience() {
        String schema = "before_feed";
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .schemas(schema)
                .target("11")
                .load()
                .migrate();
        DriverManagerDataSource source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        source.setSchema(schema);
        JdbcTemplate jdbc = new JdbcTemplate(source);
        UUID family = UUID.randomUUID();
        UUID owner = UUID.randomUUID();
        Long note = jdbc.queryForObject("INSERT INTO notes (title, status, priority, version, created_at, updated_at,"
                + " family_id, owner_user_id) VALUES ('old', 'ACTIVE', 'NORMAL', 0, now(), now(), ?, ?) RETURNING id",
                Long.class, family, owner);
        jdbc.update("INSERT INTO shares (family_id, note_id, subject, permission, granted_by_user_id, version,"
                + " created_at, updated_at) VALUES (?, ?, 2, 1, ?, 0, now(), now())", family, note, owner);

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .schemas(schema)
                .load()
                .migrate();

        assertThat(jdbc.queryForObject("SELECT position FROM note_changes WHERE kind = 1 AND entity_id = ?",
                Long.class, note)).isEqualTo(1L);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM note_change_audience WHERE entity_id = ?"
                + " AND until_position IS NULL", Integer.class, note)).isEqualTo(1);
    }
}
