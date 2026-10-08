package com.example.notesjava.note.service;

import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.merge.NoteDocument;
import com.example.notesjava.note.merge.NoteMerge;
import com.example.notesjava.note.rpc.BlockCodec;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

@Service
public class NoteDocuments {

    public static final Duration OPERATIONS_REMEMBERED = Duration.ofDays(90);

    public static final Supplier<String> IDS = () -> "s-" + UUID.randomUUID();

    private final NamedParameterJdbcTemplate jdbc;

    public NoteDocuments(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public NoteDocument load(Note note) {
        return new NoteDocument(note.getTitle(), note.getTitleRevision(), note.getRevisionSeq(),
                BlockCodec.decode(note.getBlocks(), note.getContent()), tombstones(note.getId()));
    }

    public boolean changed(Note note, NoteDocument document) {
        return !note.getTitle().equals(document.title())
                || !BlockCodec.decode(note.getBlocks(), note.getContent()).equals(document.blocks());
    }

    public void save(Note note, NoteDocument document) {
        if (!changed(note, document) && note.getRevisionSeq() == document.sequence()) {
            return;
        }
        saveTombstones(note.getId(), document.tombstones());
        note.rename(document.title());
        note.writeBlocks(BlockCodec.encode(document.blocks()), BlockCodec.toPlainText(document.blocks()));
        note.revise(document.titleRevision(), document.sequence());
    }

    public Map<String, NoteMerge.Applied> remembered(Long noteId, UUID userId, Collection<String> opIds) {
        Map<String, NoteMerge.Applied> applied = new HashMap<>();
        if (opIds.isEmpty()) {
            return applied;
        }
        jdbc.query("SELECT op_id, block_id, base_before, revision_after, conflict_kind, new_block_id FROM note_ops"
                        + " WHERE note_id = :noteId AND user_id = :userId AND op_id IN (:opIds)",
                owner(noteId, userId).addValue("opIds", opIds),
                row -> {
                    applied.put(row.getString("op_id"), new NoteMerge.Applied(
                            row.getString("block_id"),
                            row.getObject("base_before", Integer.class),
                            row.getObject("revision_after", Integer.class),
                            NoteConflictKind.forNumber(row.getInt("conflict_kind")),
                            row.getString("new_block_id")));
                });
        return applied;
    }

    public void remember(Long noteId, UUID userId, Map<String, NoteMerge.Applied> applied) {
        jdbc.batchUpdate("INSERT INTO note_ops (note_id, user_id, op_id, block_id, base_before, revision_after,"
                        + " conflict_kind, new_block_id) VALUES (:noteId, :userId, :opId, :blockId, :baseBefore,"
                        + " :revisionAfter, :kind, :newBlockId)",
                applied.entrySet().stream()
                        .map(entry -> owner(noteId, userId)
                                .addValue("opId", entry.getKey())
                                .addValue("blockId", entry.getValue().blockId())
                                .addValue("baseBefore", entry.getValue().baseBefore(), Types.INTEGER)
                                .addValue("revisionAfter", entry.getValue().revisionAfter(), Types.INTEGER)
                                .addValue("kind", entry.getValue().kind().getNumber())
                                .addValue("newBlockId", entry.getValue().newBlockId()))
                        .toArray(SqlParameterSource[]::new));
    }

    @Transactional
    public int forgetOldOperations() {
        return jdbc.update("DELETE FROM note_ops WHERE created_at < :cutoff",
                new MapSqlParameterSource("cutoff",
                        Timestamp.from(Instant.now().minus(OPERATIONS_REMEMBERED))));
    }

    private Map<String, String> tombstones(Long noteId) {
        Map<String, String> tombstones = new HashMap<>();
        jdbc.query("SELECT block_id, after_block_id FROM note_tombstones WHERE note_id = :noteId",
                new MapSqlParameterSource("noteId", noteId),
                row -> {
                    tombstones.put(row.getString("block_id"), row.getString("after_block_id"));
                });
        return tombstones;
    }

    private void saveTombstones(Long noteId, Map<String, String> tombstones) {
        jdbc.update("DELETE FROM note_tombstones WHERE note_id = :noteId", new MapSqlParameterSource("noteId", noteId));
        jdbc.batchUpdate("INSERT INTO note_tombstones (note_id, block_id, after_block_id)"
                        + " VALUES (:noteId, :blockId, :after)",
                tombstones.entrySet().stream()
                        .map(entry -> new MapSqlParameterSource()
                                .addValue("noteId", noteId)
                                .addValue("blockId", entry.getKey())
                                .addValue("after", entry.getValue()))
                        .toArray(SqlParameterSource[]::new));
    }

    private static MapSqlParameterSource owner(Long noteId, UUID userId) {
        return new MapSqlParameterSource()
                .addValue("noteId", noteId)
                .addValue("userId", userId, Types.OTHER);
    }
}
