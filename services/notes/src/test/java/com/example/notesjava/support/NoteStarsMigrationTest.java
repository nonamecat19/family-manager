package com.example.notesjava.support;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class NoteStarsMigrationTest extends AbstractIntegrationTest {

    private static final String SCHEMA = "stars_migration";
    private static final String OWNER = "11111111-1111-1111-1111-111111111111";

    private static Flyway flywayUpTo(String version) {
        return Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .schemas(SCHEMA)
                .target(version)
                .load();
    }

    @Test
    void existingStarsMoveToTheNoteOwnerAndTheOldColumnStays() {
        flywayUpTo("7").migrate();
        JdbcTemplate jdbc = new JdbcTemplate(new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        String insert = "INSERT INTO " + SCHEMA + ".notes (title, status, priority, version, created_at,"
                + " updated_at, family_id, owner_user_id, starred)"
                + " VALUES (?, 'ACTIVE', 'NORMAL', 0, now(), now(), gen_random_uuid(), ?::uuid, ?)";
        jdbc.update(insert, "starred", OWNER, true);
        jdbc.update(insert, "plain", OWNER, false);
        jdbc.update(insert, "ownerless", null, true);

        flywayUpTo("8").migrate();

        assertThat(jdbc.queryForList("SELECT n.title FROM " + SCHEMA + ".note_stars s JOIN " + SCHEMA
                + ".notes n ON n.id = s.note_id AND n.owner_user_id = s.user_id", String.class))
                .isEqualTo(List.of("starred"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM " + SCHEMA + ".notes WHERE starred", Integer.class))
                .isEqualTo(2);
    }
}
