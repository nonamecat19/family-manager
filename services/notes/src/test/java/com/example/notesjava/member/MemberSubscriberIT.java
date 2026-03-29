package com.example.notesjava.member;

import com.example.notesjava.support.AbstractIntegrationTest;
import io.nats.client.Connection;
import io.nats.client.Nats;
import io.nats.client.api.StorageType;
import io.nats.client.api.StreamConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class MemberSubscriberIT extends AbstractIntegrationTest {

    static final GenericContainer<?> NATS = new GenericContainer<>(
            "nats:2.15.3-alpine@sha256:558394a23dd3c36f2d3a64b51865fd09908010e80a542cea5e75c2af543ed62a")
            .withCommand("-js")
            .withExposedPorts(4222)
            .waitingFor(Wait.forLogMessage(".*Server is ready.*", 1));

    static {
        NATS.start();
    }

    private static String url() {
        return "nats://" + NATS.getHost() + ":" + NATS.getMappedPort(4222);
    }

    @DynamicPropertySource
    static void events(DynamicPropertyRegistry registry) {
        registry.add("notes.events.nats-url", MemberSubscriberIT::url);
        registry.add("notes.events.interval", () -> "PT1H");
    }

    @Autowired
    private MemberSubscriber subscriber;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void projectsMemberEventsOnceTheFamilyStreamExists() throws Exception {
        UUID family = UUID.randomUUID();
        UUID member = UUID.randomUUID();
        try (Connection connection = Nats.connect(url())) {
            connection.jetStreamManagement().addStream(StreamConfiguration.builder()
                    .name("FAMILY").subjects("family.>").storageType(StorageType.File).build());
            waitFor(subscriber::isSubscribed, Duration.ofSeconds(60));

            connection.jetStream().publish(MemberProjection.JOINED, MemberPayloads.joined(family, member, 2));
            connection.jetStream().publish(MemberProjection.REMOVED,
                    MemberPayloads.removed(family, member, 3, Instant.now()));
            waitFor(() -> List.of(true).equals(removed(family, member)), Duration.ofSeconds(30));
        }

        assertThat(jdbc.queryForObject("SELECT revision FROM notes_member_revisions"
                + " WHERE family_id = ? AND user_id = ?", Long.class, family, member)).isEqualTo(3);
    }

    private List<Boolean> removed(UUID family, UUID member) {
        return jdbc.queryForList("SELECT removed FROM notes_member_revisions WHERE family_id = ? AND user_id = ?",
                Boolean.class, family, member);
    }

    private static void waitFor(BooleanSupplier condition, Duration limit) throws InterruptedException {
        long deadline = System.nanoTime() + limit.toNanos();
        while (!condition.getAsBoolean()) {
            assertThat(System.nanoTime()).as("condition within " + limit).isLessThan(deadline);
            Thread.sleep(100);
        }
    }
}
