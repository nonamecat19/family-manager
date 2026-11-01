package com.example.notesjava.note.merge;

import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.Formatting;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import com.nnc.familymanager.notes.v1.NoteOp;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

public final class NoteMerge {

    private static final String TITLE = "";

    private final NoteDocument document;
    private final String author;
    private final Supplier<String> ids;
    private final Map<String, Applied> remembered;
    private final Map<String, Applied> fresh = new HashMap<>();
    private final Map<String, Chain> chains = new HashMap<>();
    private final Map<String, String> renames = new HashMap<>();
    private final Map<String, Copy> copies = new HashMap<>();

    public NoteMerge(NoteDocument document, String author, Supplier<String> ids, Map<String, Applied> remembered) {
        this.document = document;
        this.author = author;
        this.ids = ids;
        this.remembered = remembered;
    }

    public record Applied(String blockId, Integer baseBefore, Integer revisionAfter, NoteConflictKind kind,
                          String newBlockId) {

        static final Applied NOTHING = new Applied("", null, null,
                NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, "");

        public boolean conflicted() {
            return kind != NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED;
        }
    }

    private record Chain(Integer acceptedBase, int revision) {
    }

    private record Copy(int base, String blockId, int revision) {
    }

    public Map<String, Applied> fresh() {
        return fresh;
    }

    public Applied apply(NoteOp op) {
        Applied before = remembered.getOrDefault(op.getOpId(), fresh.get(op.getOpId()));
        if (before != null) {
            replayed(op, before);
            return before;
        }
        Applied applied = switch (op.getOpCase()) {
            case SET_TITLE -> setTitle(op.getSetTitle().getTitle(), op.getSetTitle().getBaseRevision());
            case INSERT_BLOCK -> insert(op.getInsertBlock().getBlock(), op.getInsertBlock().getAfterBlockId());
            case UPDATE_BLOCK -> update(op.getUpdateBlock().getBlock(), op.getUpdateBlock().getBaseRevision());
            case SET_CHECKED -> setChecked(op.getSetChecked().getBlockId(), op.getSetChecked().getChecked());
            case MOVE_BLOCK -> move(op.getMoveBlock().getBlockId(), op.getMoveBlock().getAfterBlockId());
            case DELETE_BLOCK -> delete(op.getDeleteBlock().getBlockId(), op.getDeleteBlock().getBaseRevision());
            case OP_NOT_SET -> throw new IllegalArgumentException("an operation is required");
        };
        fresh.put(op.getOpId(), applied);
        return applied;
    }

    private void replayed(NoteOp op, Applied applied) {
        if (applied.kind() == NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RENAMED && !applied.blockId().isEmpty()) {
            renames.put(applied.blockId(), applied.newBlockId());
        }
        if (applied.revisionAfter() == null) {
            return;
        }
        String key = op.getOpCase() == NoteOp.OpCase.SET_TITLE ? TITLE : current(applied.blockId());
        if (applied.kind() == NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED
                || applied.kind() == NoteConflictKind.NOTE_CONFLICT_KIND_TITLE_COPIED) {
            int copy = document.indexOf(applied.newBlockId());
            if (copy >= 0 && document.block(copy).getRevision() == applied.revisionAfter()) {
                copies.put(key, new Copy(applied.baseBefore(), applied.newBlockId(), applied.revisionAfter()));
            }
            return;
        }
        int index = key.equals(TITLE) ? -1 : document.indexOf(key);
        if (!key.equals(TITLE) && index < 0) {
            return;
        }
        int revision = key.equals(TITLE) ? document.titleRevision() : document.block(index).getRevision();
        if (revision == applied.revisionAfter()) {
            chains.put(key, new Chain(applied.baseBefore(), revision));
        }
    }

    private String current(String blockId) {
        return renames.getOrDefault(blockId, blockId);
    }

    private boolean seen(String key, int base, int revision) {
        if (base == revision) {
            return true;
        }
        Chain chain = chains.get(key);
        return chain != null && chain.revision() == revision
                && (chain.acceptedBase() == null || chain.acceptedBase() == base);
    }

    private Integer chain(String key, int base, int previous, int revision) {
        Chain earlier = chains.get(key);
        Integer accepted = earlier != null && earlier.revision() == previous ? earlier.acceptedBase() : (Integer) base;
        chains.put(key, new Chain(accepted, revision));
        return accepted;
    }

    private Applied setTitle(String title, int base) {
        if (document.title().equals(title)) {
            return Applied.NOTHING;
        }
        int revision = document.titleRevision();
        if (seen(TITLE, base, revision)) {
            document.retitle(title);
            Integer accepted = chain(TITLE, base, revision, document.titleRevision());
            return new Applied(TITLE, accepted, document.titleRevision(),
                    NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, "");
        }
        return keepBoth(TITLE, base, Block.newBuilder()
                .setType(BlockType.BLOCK_TYPE_PARAGRAPH)
                .setText(title)
                .setConflictOfTitle(true)
                .setConflictAuthorUserId(author)
                .build(), 0, NoteConflictKind.NOTE_CONFLICT_KIND_TITLE_COPIED);
    }

    private Applied insert(Block block, String after) {
        Block incoming = content(block).setId(block.getId()).build();
        String requested = incoming.getId();
        String id = requested;
        int existing = id.isEmpty() ? -1 : document.indexOf(id);
        if (existing >= 0 && sameContent(document.block(existing), incoming)) {
            return Applied.NOTHING;
        }
        boolean renamed = id.isEmpty() || existing >= 0;
        if (renamed) {
            id = newId();
        }
        int position = document.positionAfter(current(after), document.live().size());
        if (renamed && !requested.isEmpty()) {
            renames.put(requested, id);
        }
        int revision = document.nextRevision();
        document.insert(position, content(incoming).setId(id).setRevision(revision).build());
        chains.put(id, new Chain(null, revision));
        return renamed
                ? new Applied(requested, null, revision, NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RENAMED, id)
                : new Applied(id, null, revision, NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, "");
    }

    private Applied update(Block block, int base) {
        Block incoming = content(block).setId(block.getId()).build();
        String id = current(incoming.getId());
        int index = document.indexOf(id);
        if (index < 0) {
            int revision = document.nextRevision();
            document.insert(document.restoredPosition(id), content(block).setId(id).setRevision(revision).build());
            chains.put(id, new Chain(base, revision));
            return new Applied(id, base, revision, NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RESTORED, "");
        }
        Block stored = document.block(index);
        if (!block.hasFormatting()) {
            incoming = inheriting(stored, incoming);
        }
        if (sameContent(stored, incoming)) {
            return Applied.NOTHING;
        }
        boolean current = seen(id, base, stored.getRevision());
        if (current || sameText(stored, incoming)) {
            int revision = document.nextRevision();
            Block.Builder next = stored.toBuilder()
                    .clearFormatting()
                    .setType(incoming.getType())
                    .setText(incoming.getText())
                    .setLevel(incoming.getLevel())
                    .setImageUrl(incoming.getImageUrl())
                    .setLanguage(incoming.getLanguage())
                    .setRevision(revision);
            if (incoming.hasFormatting()) {
                next.setFormatting(incoming.getFormatting());
            }
            document.set(index, next.build());
            if (!current) {
                return Applied.NOTHING;
            }
            Integer accepted = chain(id, base, stored.getRevision(), revision);
            return new Applied(id, accepted, revision, NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, "");
        }
        return keepBoth(id, base, content(incoming)
                .setConflictOfBlockId(id)
                .setConflictAuthorUserId(author)
                .build(), index + 1, NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED);
    }

    private Applied keepBoth(String key, int base, Block incoming, int position, NoteConflictKind kind) {
        Copy earlier = copies.get(key);
        int index = earlier != null && earlier.base() == base ? document.indexOf(earlier.blockId()) : -1;
        String id;
        int revision;
        if (index >= 0 && document.block(index).getRevision() == earlier.revision()) {
            Block copy = document.block(index);
            id = copy.getId();
            revision = copy.getRevision();
            if (!sameContent(copy, incoming)) {
                revision = document.nextRevision();
                document.set(index, incoming.toBuilder()
                        .setId(id)
                        .setChecked(copy.getChecked())
                        .setTaskId(copy.getTaskId())
                        .setRevision(revision)
                        .build());
            }
        } else {
            Block same = document.live().stream()
                    .filter(block -> block.getConflictOfBlockId().equals(incoming.getConflictOfBlockId())
                            && block.getConflictOfTitle() == incoming.getConflictOfTitle()
                            && block.getConflictAuthorUserId().equals(author)
                            && sameText(block, incoming)
                            && block.getFormatting().equals(incoming.getFormatting()))
                    .findFirst()
                    .orElse(null);
            if (same != null) {
                id = same.getId();
                revision = same.getRevision();
            } else {
                id = newId();
                revision = document.nextRevision();
                document.insert(position, incoming.toBuilder().setId(id).setRevision(revision).build());
            }
        }
        copies.put(key, new Copy(base, id, revision));
        return new Applied(key, base, revision, kind, id);
    }

    private Applied setChecked(String blockId, boolean checked) {
        int index = document.indexOf(current(blockId));
        if (index >= 0) {
            document.set(index, document.block(index).toBuilder().setChecked(checked).build());
        }
        return Applied.NOTHING;
    }

    private Applied move(String blockId, String after) {
        String id = current(blockId);
        String anchor = current(after);
        int index = document.indexOf(id);
        if (index < 0 || anchor.equals(id)) {
            return Applied.NOTHING;
        }
        document.move(index, anchor);
        return Applied.NOTHING;
    }

    private Applied delete(String blockId, int base) {
        String id = current(blockId);
        int index = document.indexOf(id);
        if (index < 0) {
            return Applied.NOTHING;
        }
        if (!seen(id, base, document.block(index).getRevision())) {
            return new Applied(id, null, null, NoteConflictKind.NOTE_CONFLICT_KIND_DELETE_IGNORED, "");
        }
        document.remove(index);
        chains.remove(id);
        return Applied.NOTHING;
    }

    public static void replace(NoteDocument document, String title, List<Block> incoming, boolean keepIncomingMarks,
                               Supplier<String> ids) {
        Map<String, Block> stored = new HashMap<>();
        document.live().forEach(block -> stored.put(block.getId(), block));
        Set<String> taken = new HashSet<>(stored.keySet());
        incoming.forEach(block -> taken.add(block.getId()));

        Set<String> used = new HashSet<>();
        List<Block> next = new ArrayList<>(incoming.size());
        for (Block sent : incoming) {
            String id = sent.getId();
            if (id.isEmpty() || !used.add(id)) {
                id = unused(ids, taken);
                used.add(id);
            }
            Block old = stored.get(id);
            Block block = content(sent).setId(id).build();
            if (!keepIncomingMarks && !sent.hasFormatting() && old != null) {
                block = inheriting(old, block);
            }
            Block.Builder merged = block.toBuilder();
            if (old != null && sameContent(old, block)) {
                merged.setRevision(old.getRevision());
            } else {
                merged.setRevision(document.nextRevision());
            }
            Block marks = old != null && sameText(old, block) ? old : keepIncomingMarks && old == null ? sent : null;
            if (marks != null) {
                merged.setConflictOfBlockId(marks.getConflictOfBlockId())
                        .setConflictAuthorUserId(marks.getConflictAuthorUserId())
                        .setConflictOfTitle(marks.getConflictOfTitle());
            }
            Block linked = old != null ? old : keepIncomingMarks ? sent : null;
            if (linked != null) {
                merged.setTaskId(linked.getTaskId());
            }
            next.add(merged.build());
        }
        document.replaceAll(next);
        if (!document.title().equals(title)) {
            document.retitle(title);
        }
    }

    public static void link(NoteDocument document, String blockId, String taskId) {
        int index = document.indexOf(blockId);
        document.set(index, document.block(index).toBuilder().setTaskId(taskId).build());
    }

    public static List<Block> identified(List<Block> blocks, Supplier<String> ids) {
        Set<String> taken = new HashSet<>();
        blocks.forEach(block -> taken.add(block.getId()));
        Set<String> used = new HashSet<>();
        List<Block> result = new ArrayList<>(blocks.size());
        for (Block block : blocks) {
            if (block.getId().isEmpty() || !used.add(block.getId())) {
                String id = unused(ids, taken);
                used.add(id);
                result.add(block.toBuilder().setId(id).build());
            } else {
                result.add(block);
            }
        }
        return result;
    }

    private String newId() {
        Set<String> taken = new HashSet<>();
        document.live().forEach(block -> taken.add(block.getId()));
        taken.addAll(document.tombstones().keySet());
        return unused(ids, taken);
    }

    private static String unused(Supplier<String> ids, Set<String> taken) {
        String id = ids.get();
        while (!taken.add(id)) {
            id = ids.get();
        }
        return id;
    }

    private static Block inheriting(Block stored, Block incoming) {
        return stored.hasFormatting() && stored.getText().equals(incoming.getText())
                ? incoming.toBuilder().setFormatting(stored.getFormatting()).build()
                : incoming;
    }

    private static Block.Builder content(Block block) {
        Block.Builder content = Block.newBuilder()
                .setType(block.getType())
                .setText(block.getText())
                .setChecked(block.getChecked())
                .setLevel(block.getLevel())
                .setImageUrl(block.getImageUrl())
                .setLanguage(block.getLanguage());
        Formatting formatting = InlineFormatting.clean(block.getText(), block.getFormatting());
        if (formatting.getMarksCount() > 0) {
            content.setFormatting(formatting);
        }
        return content;
    }

    private static boolean sameText(Block left, Block right) {
        return left.getText().equals(right.getText()) && left.getImageUrl().equals(right.getImageUrl());
    }

    private static boolean sameContent(Block left, Block right) {
        return sameText(left, right)
                && left.getTypeValue() == right.getTypeValue()
                && left.getLevel() == right.getLevel()
                && left.getLanguage().equals(right.getLanguage())
                && left.getFormatting().equals(right.getFormatting());
    }
}
