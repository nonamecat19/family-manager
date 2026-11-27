package com.example.notesjava.events;

import com.example.notesjava.support.RpcIntegrationTest;
import com.google.protobuf.InvalidProtocolBufferException;
import com.nnc.familymanager.notes.v1.AddCommentRequest;
import com.nnc.familymanager.notes.v1.AddCommentResponse;
import com.nnc.familymanager.notes.v1.CommentAddedEvent;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.NoteSharedEvent;
import com.nnc.familymanager.notes.v1.SharePermission;
import io.nats.client.Connection;
import io.nats.client.Message;
import io.nats.client.Nats;
import io.nats.client.api.StreamConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
class NoteEventsIT extends RpcIntegrationTest {

    @Container
    static final GenericContainer<?> NATS = new GenericContainer<>(
            "nats:2.15.3-alpine@sha256:558394a23dd3c36f2d3a64b51865fd09908010e80a542cea5e75c2af543ed62a")
            .withCommand("-js")
            .withExposedPorts(4222)
            .waitingFor(Wait.forLogMessage(".*Server is ready.*", 1));

    private static String url() {
        return "nats://" + NATS.getHost() + ":" + NATS.getMappedPort(4222);
    }

    @DynamicPropertySource
    static void events(DynamicPropertyRegistry registry) {
        registry.add("notes.events.nats-url", NoteEventsIT::url);
        registry.add("notes.events.interval", () -> "PT1H");
    }

    @Autowired
    private EventRelay relay;

    @Autowired
    private NoteEvents events;

    @Autowired
    private org.springframework.transaction.PlatformTransactionManager transactions;

    private int pending() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM note_event_outbox WHERE published_at IS NULL", Integer.class);
    }

    @Test
    void sharesAndCommentsArePublishedOnceWithIdsOnly() throws Exception {
        jdbc.update("DELETE FROM note_event_outbox");
        Note note = createNote("surprise party", "", paragraph("b1", "do not tell anyone"));
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        AddCommentResponse comment = call("AddComment",
                AddCommentRequest.newBuilder().setNoteId(note.getId()).setBody("secret words"));
        assertThat(pending()).isEqualTo(2);

        relay.publishPending();
        relay.publishPending();
        assertThat(pending()).isZero();

        try (Connection connection = Nats.connect(url())) {
            StreamConfiguration stream = connection.jetStreamManagement().getStreamInfo("NOTES").getConfiguration();
            assertThat(stream.getSubjects()).containsExactly("notes.>");
            assertThat(stream.getDuplicateWindow()).isEqualTo(Duration.ofHours(2));
            assertThat(connection.jetStreamManagement().getStreamInfo("NOTES").getStreamState().getMsgCount())
                    .isEqualTo(2);

            Message shared = last(connection, NoteEvents.NOTE_SHARED);
            NoteSharedEvent sharedEvent = NoteSharedEvent.parseFrom(shared.getData());
            assertThat(shared.getHeaders().getFirst("Nats-Msg-Id")).isNotBlank();
            assertThat(sharedEvent.getNoteId()).isEqualTo(note.getId());
            assertThat(sharedEvent.getMemberUserId()).isEqualTo(OTHER);
            assertThat(sharedEvent.getSharedByUserId()).isEqualTo(OWNER);

            Message added = last(connection, NoteEvents.COMMENT_ADDED);
            CommentAddedEvent commentEvent = CommentAddedEvent.parseFrom(added.getData());
            assertThat(commentEvent.getCommentId()).isEqualTo(comment.getComment().getId());
            assertThat(commentEvent.getNoteOwnerUserId()).isEqualTo(OWNER);
            for (Message message : List.of(shared, added)) {
                assertThat(new String(message.getData())).doesNotContain("secret", "surprise", "tell");
            }
        }
    }

    @Test
    void anUnreachableServerLeavesEventsWaitingWhileNotesKeepWorking() throws InvalidProtocolBufferException {
        jdbc.update("DELETE FROM note_event_outbox");
        Note note = createNote("offline broker");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        assertThat(get(note.getId()).getShared()).isTrue();

        try (NatsPublisher unreachable = new NatsPublisher("nats://127.0.0.1:1")) {
            new EventRelay(events, unreachable, transactions).publishPending();
        }

        assertThat(pending()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT attempts FROM note_event_outbox", Integer.class)).isEqualTo(1);
    }

    private static Message last(Connection connection, String subject) throws Exception {
        io.nats.client.api.MessageInfo info = connection.jetStreamManagement().getLastMessage("NOTES", subject);
        return io.nats.client.impl.NatsMessage.builder()
                .subject(subject).headers(info.getHeaders()).data(info.getData()).build();
    }
}
