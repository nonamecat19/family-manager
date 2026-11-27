package com.example.notesjava.events;

import com.example.notesjava.note.domain.Note;
import com.example.notesjava.share.domain.Share;
import com.google.protobuf.Message;
import com.google.protobuf.Timestamp;
import com.nnc.familymanager.notes.v1.CommentAddedEvent;
import com.nnc.familymanager.notes.v1.NoteSharedEvent;
import com.nnc.familymanager.notes.v1.ShareSubject;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Types;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class NoteEvents {

    public static final String NOTE_SHARED = "notes.note.shared";
    public static final String COMMENT_ADDED = "notes.comment.added";

    private final NamedParameterJdbcTemplate jdbc;

    public NoteEvents(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Pending(UUID id, String subject, byte[] payload, int attempts) {
    }

    public void shared(Share share) {
        NoteSharedEvent.Builder event = NoteSharedEvent.newBuilder()
                .setFamilyId(share.getFamilyId().toString())
                .setShareId(String.valueOf(share.getId()))
                .setSubject(share.getSubject() == Share.FAMILY
                        ? ShareSubject.SHARE_SUBJECT_FAMILY
                        : ShareSubject.SHARE_SUBJECT_MEMBER)
                .setSharedByUserId(share.getGrantedByUserId().toString())
                .setOccurredAt(now());
        if (share.getNoteId() != null) {
            event.setNoteId(String.valueOf(share.getNoteId()));
        }
        if (share.getNotebookId() != null) {
            event.setNotebookId(String.valueOf(share.getNotebookId()));
        }
        if (share.getMemberUserId() != null) {
            event.setMemberUserId(share.getMemberUserId().toString());
        }
        add(NOTE_SHARED, event.build());
    }

    public void commented(Note note, Long commentId, UUID author) {
        CommentAddedEvent.Builder event = CommentAddedEvent.newBuilder()
                .setFamilyId(note.getFamilyId().toString())
                .setNoteId(String.valueOf(note.getId()))
                .setCommentId(String.valueOf(commentId))
                .setAuthorUserId(author.toString())
                .setOccurredAt(now());
        if (note.getOwnerUserId() != null) {
            event.setNoteOwnerUserId(note.getOwnerUserId().toString());
        }
        add(COMMENT_ADDED, event.build());
    }

    private void add(String subject, Message event) {
        jdbc.update("INSERT INTO note_event_outbox (id, subject, payload) VALUES (:id, :subject, :payload)",
                new MapSqlParameterSource()
                        .addValue("id", UUID.randomUUID(), Types.OTHER)
                        .addValue("subject", subject)
                        .addValue("payload", event.toByteArray()));
    }

    public List<Pending> claim(int limit) {
        return jdbc.query("SELECT id, subject, payload, attempts FROM note_event_outbox"
                        + " WHERE published_at IS NULL AND available_at <= now()"
                        + " ORDER BY created_at, id LIMIT :limit FOR UPDATE SKIP LOCKED",
                new MapSqlParameterSource("limit", limit),
                (row, index) -> new Pending(row.getObject("id", UUID.class), row.getString("subject"),
                        row.getBytes("payload"), row.getInt("attempts")));
    }

    public void published(UUID id) {
        jdbc.update("UPDATE note_event_outbox SET published_at = now(), last_error = NULL WHERE id = :id",
                new MapSqlParameterSource().addValue("id", id, Types.OTHER));
    }

    public void failed(Pending event, String error) {
        jdbc.update("UPDATE note_event_outbox SET attempts = attempts + 1, last_error = :error,"
                        + " available_at = now() + make_interval(secs => :delay) WHERE id = :id",
                new MapSqlParameterSource()
                        .addValue("id", event.id(), Types.OTHER)
                        .addValue("error", error)
                        .addValue("delay", (double) Math.min(300, 1L << Math.min(event.attempts(), 9))));
    }

    @Transactional
    public int prune() {
        return jdbc.update("DELETE FROM note_event_outbox WHERE published_at < now() - INTERVAL '7 days'"
                        + " OR created_at < now() - INTERVAL '30 days'",
                new MapSqlParameterSource());
    }

    private static Timestamp now() {
        Instant now = Instant.now();
        return Timestamp.newBuilder().setSeconds(now.getEpochSecond()).setNanos(now.getNano()).build();
    }
}
