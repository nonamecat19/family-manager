package com.example.notesjava.attachment;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.UUID;

@Service
public class Attachments {

    public static final Duration UPLOAD_VALID = Duration.ofMinutes(10);
    public static final Duration LINK_VALID = Duration.ofMinutes(5);
    public static final Duration UNFINISHED_KEPT = Duration.ofHours(24);

    private static final String COLUMNS = "id, family_id, note_id, uploaded_by_user_id, file_name, content_type,"
            + " size_bytes, object_key, upload_key, created_at, confirmed_at";

    private static final RowMapper<Attachment> MAPPER = (rs, row) -> new Attachment(
            rs.getLong("id"),
            rs.getObject("family_id", UUID.class),
            rs.getObject("note_id", Long.class),
            rs.getObject("uploaded_by_user_id", UUID.class),
            rs.getString("file_name"),
            rs.getString("content_type"),
            rs.getInt("size_bytes"),
            rs.getString("object_key"),
            rs.getString("upload_key"),
            rs.getTimestamp("created_at").toInstant(),
            rs.getTimestamp("confirmed_at") != null);

    public record Attachment(long id, UUID familyId, Long noteId, UUID uploadedBy, String fileName, String contentType,
                             int sizeBytes, String objectKey, String uploadKey, Instant createdAt, boolean confirmed) {
    }

    private final NamedParameterJdbcTemplate jdbc;
    private final ObjectProvider<AttachmentStore> stores;

    public Attachments(NamedParameterJdbcTemplate jdbc, ObjectProvider<AttachmentStore> stores) {
        this.jdbc = jdbc;
        this.stores = stores;
    }

    public Optional<AttachmentStore> store() {
        return Optional.ofNullable(stores.getIfAvailable());
    }

    public Attachment begin(UUID familyId, Long noteId, UUID userId, String fileName, String contentType, int size) {
        return begin(familyId, noteId, userId, fileName, contentType, size, "");
    }

    public Attachment begin(UUID familyId, Long noteId, UUID userId, String fileName, String contentType, int size,
                            String clientUploadId) {
        String object = UUID.randomUUID().toString();
        String objectKey = familyId + "/" + noteId + "/" + object;
        String uploadKey = "uploads/" + object;
        if (clientUploadId.isEmpty()) {
            return insert(familyId, noteId, userId, fileName, contentType, size, objectKey, uploadKey, false);
        }
        Optional<Attachment> pending = pending(familyId, noteId, userId, clientUploadId);
        if (pending.isEmpty()) {
            pending = jdbc.query("INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name,"
                            + " content_type, size_bytes, object_key, upload_key, client_upload_id) VALUES (:familyId,"
                            + " :noteId, :userId, :fileName, :contentType, :size, :objectKey, :uploadKey, :clientUploadId)"
                            + " ON CONFLICT (family_id, uploaded_by_user_id, note_id, client_upload_id)"
                            + " WHERE confirmed_at IS NULL AND client_upload_id IS NOT NULL DO NOTHING"
                            + " RETURNING " + COLUMNS,
                    new MapSqlParameterSource()
                            .addValue("familyId", familyId, Types.OTHER)
                            .addValue("noteId", noteId)
                            .addValue("userId", userId, Types.OTHER)
                            .addValue("fileName", fileName)
                            .addValue("contentType", contentType)
                            .addValue("size", size)
                            .addValue("objectKey", objectKey)
                            .addValue("uploadKey", uploadKey)
                            .addValue("clientUploadId", clientUploadId), MAPPER)
                    .stream().findFirst();
            if (pending.isPresent()) {
                return pending.get();
            }
            pending = pending(familyId, noteId, userId, clientUploadId);
        }
        Attachment existing = pending.orElseThrow(
                () -> new IllegalStateException("a pending upload vanished while it was being reused"));
        if (!existing.fileName().equals(fileName) || !existing.contentType().equals(contentType)
                || existing.sizeBytes() != size) {
            throw new IllegalArgumentException("client_upload_id was already used for another file");
        }
        return existing;
    }

    private Optional<Attachment> pending(UUID familyId, Long noteId, UUID userId, String clientUploadId) {
        return jdbc.query("SELECT " + COLUMNS + " FROM note_attachments WHERE family_id = :familyId"
                        + " AND uploaded_by_user_id = :userId AND note_id = :noteId"
                        + " AND client_upload_id = :clientUploadId AND confirmed_at IS NULL FOR UPDATE",
                new MapSqlParameterSource()
                        .addValue("familyId", familyId, Types.OTHER)
                        .addValue("noteId", noteId)
                        .addValue("userId", userId, Types.OTHER)
                        .addValue("clientUploadId", clientUploadId), MAPPER)
                .stream().findFirst();
    }

    public String uploadUrl(AttachmentStore store, Attachment attachment) {
        return store.uploadUrl(attachment.uploadKey(), UPLOAD_VALID, attachment.sizeBytes());
    }

    public boolean uploaded(AttachmentStore store, Attachment attachment) {
        return attachment.confirmed() || store.size(attachment.uploadKey()).isPresent() || verifiedEarlier(store, attachment);
    }

    private boolean verifiedEarlier(AttachmentStore store, Attachment attachment) {
        return store.size(attachment.objectKey()).orElse(-1) == attachment.sizeBytes()
                && AttachmentRules.looksLike(attachment.contentType(),
                store.head(attachment.objectKey(), AttachmentRules.HEADER_BYTES));
    }

    public Attachment confirm(AttachmentStore store, Attachment attachment) {
        if (attachment.confirmed()) {
            return attachment;
        }
        verify(store, attachment);
        return markConfirmed(attachment);
    }

    public void verify(AttachmentStore store, Attachment attachment) {
        if (attachment.confirmed()) {
            return;
        }
        if (store.size(attachment.uploadKey()).isEmpty() && verifiedEarlier(store, attachment)) {
            return;
        }
        store.copy(attachment.uploadKey(), attachment.objectKey());
        OptionalLong stored = store.size(attachment.objectKey());
        if (stored.orElse(-1) != attachment.sizeBytes()
                || !AttachmentRules.looksLike(attachment.contentType(),
                store.head(attachment.objectKey(), AttachmentRules.HEADER_BYTES))) {
            store.delete(attachment.objectKey());
            store.delete(attachment.uploadKey());
            throw new IllegalArgumentException("the uploaded file does not match the declared size and type");
        }
        store.delete(attachment.uploadKey());
    }

    public Attachment markConfirmed(Attachment attachment) {
        jdbc.update("UPDATE note_attachments SET confirmed_at = now() WHERE id = :id AND confirmed_at IS NULL",
                new MapSqlParameterSource("id", attachment.id()));
        return find(attachment.familyId(), attachment.id()).orElseThrow();
    }

    public Attachment keep(AttachmentStore store, UUID familyId, Long noteId, UUID userId, String objectKey,
                           String fileName, String contentType, byte[] data) {
        Optional<Attachment> existing = jdbc.query("SELECT " + COLUMNS + " FROM note_attachments"
                        + " WHERE note_id = :noteId AND object_key = :objectKey",
                new MapSqlParameterSource("noteId", noteId).addValue("objectKey", objectKey), MAPPER)
                .stream().findFirst();
        if (existing.isPresent()) {
            return existing.get();
        }
        store.put(objectKey, data, contentType);
        return insert(familyId, noteId, userId, fileName, contentType, data.length, objectKey, null, true);
    }

    public Optional<Attachment> find(UUID familyId, long id) {
        return jdbc.query("SELECT " + COLUMNS + " FROM note_attachments WHERE id = :id AND family_id = :familyId",
                new MapSqlParameterSource("id", id).addValue("familyId", familyId, Types.OTHER), MAPPER)
                .stream().findFirst();
    }

    public List<Attachment> onNote(Long noteId) {
        return jdbc.query("SELECT " + COLUMNS + " FROM note_attachments"
                        + " WHERE note_id = :noteId AND confirmed_at IS NOT NULL ORDER BY id",
                new MapSqlParameterSource("noteId", noteId), MAPPER);
    }

    public String downloadUrl(AttachmentStore store, Attachment attachment) {
        return store.downloadUrl(attachment.objectKey(), attachment.contentType(),
                AttachmentRules.disposition(attachment.contentType(), attachment.fileName()), LINK_VALID);
    }

    public int cleanUp() {
        AttachmentStore store = stores.getIfAvailable();
        if (store == null) {
            return 0;
        }
        Instant now = Instant.now();
        List<Attachment> dead = jdbc.query("SELECT " + COLUMNS + " FROM note_attachments"
                        + " WHERE note_id IS NULL OR (confirmed_at IS NULL AND created_at < :cutoff)",
                new MapSqlParameterSource("cutoff", Timestamp.from(now.minus(UNFINISHED_KEPT))), MAPPER);
        for (Attachment attachment : dead) {
            store.delete(attachment.objectKey());
            if (attachment.uploadKey() != null) {
                store.delete(attachment.uploadKey());
            }
            jdbc.update("DELETE FROM note_attachments WHERE id = :id", new MapSqlParameterSource("id", attachment.id()));
        }
        List<Attachment> finished = jdbc.query("SELECT " + COLUMNS + " FROM note_attachments"
                        + " WHERE confirmed_at IS NOT NULL AND upload_key IS NOT NULL AND created_at < :cutoff",
                new MapSqlParameterSource("cutoff", Timestamp.from(now.minus(UPLOAD_VALID.multipliedBy(2)))), MAPPER);
        for (Attachment attachment : finished) {
            store.delete(attachment.uploadKey());
            jdbc.update("UPDATE note_attachments SET upload_key = NULL WHERE id = :id",
                    new MapSqlParameterSource("id", attachment.id()));
        }
        return dead.size();
    }

    private Attachment insert(UUID familyId, Long noteId, UUID userId, String fileName, String contentType, int size,
                              String objectKey, String uploadKey, boolean confirmed) {
        return jdbc.queryForObject("INSERT INTO note_attachments (family_id, note_id, uploaded_by_user_id, file_name,"
                        + " content_type, size_bytes, object_key, upload_key, confirmed_at) VALUES (:familyId, :noteId,"
                        + " :userId, :fileName, :contentType, :size, :objectKey, :uploadKey,"
                        + " CASE WHEN :confirmed THEN now() END) RETURNING " + COLUMNS,
                new MapSqlParameterSource()
                        .addValue("familyId", familyId, Types.OTHER)
                        .addValue("noteId", noteId)
                        .addValue("userId", userId, Types.OTHER)
                        .addValue("fileName", fileName)
                        .addValue("contentType", contentType)
                        .addValue("size", size)
                        .addValue("objectKey", objectKey)
                        .addValue("uploadKey", uploadKey, Types.VARCHAR)
                        .addValue("confirmed", confirmed),
                MAPPER);
    }
}
