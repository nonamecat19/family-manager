package com.example.notesjava.note.merge;

import com.nnc.familymanager.notes.v1.Block;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class NoteDocument {

    private static final String START = "";

    private String title;
    private int titleRevision;
    private int sequence;
    private final List<Block> blocks;
    private final Map<String, String> tombstones;

    public NoteDocument(String title, int titleRevision, int sequence, List<Block> blocks,
                        Map<String, String> tombstones) {
        this.title = title;
        this.titleRevision = titleRevision;
        this.sequence = sequence;
        this.blocks = new ArrayList<>(blocks);
        this.tombstones = new HashMap<>(tombstones);
    }

    public String title() {
        return title;
    }

    public int titleRevision() {
        return titleRevision;
    }

    public int sequence() {
        return sequence;
    }

    public List<Block> blocks() {
        return List.copyOf(blocks);
    }

    public Map<String, String> tombstones() {
        return Map.copyOf(tombstones);
    }

    int nextRevision() {
        return ++sequence;
    }

    void retitle(String next) {
        title = next;
        titleRevision = nextRevision();
    }

    int indexOf(String blockId) {
        for (int i = 0; i < blocks.size(); i++) {
            if (blocks.get(i).getId().equals(blockId)) {
                return i;
            }
        }
        return -1;
    }

    Block block(int index) {
        return blocks.get(index);
    }

    List<Block> live() {
        return blocks;
    }

    void set(int index, Block block) {
        blocks.set(index, block);
    }

    void insert(int index, Block block) {
        blocks.add(index, block);
        tombstones.remove(block.getId());
    }

    void remove(int index) {
        Block gone = blocks.remove(index);
        tombstones.put(gone.getId(), index == 0 ? START : blocks.get(index - 1).getId());
        dropDanglingMarks();
    }

    int positionAfter(String anchor, int fallback) {
        Set<String> seen = new HashSet<>();
        String current = anchor;
        while (!current.equals(START)) {
            int index = indexOf(current);
            if (index >= 0) {
                return index + 1;
            }
            if (!tombstones.containsKey(current) || !seen.add(current)) {
                return fallback;
            }
            current = tombstones.get(current);
        }
        return 0;
    }

    void move(int index, String anchor) {
        Block moving = blocks.remove(index);
        String origin = index == 0 ? START : blocks.get(index - 1).getId();
        String previous = tombstones.put(moving.getId(), origin);
        int position = positionAfter(anchor, blocks.size());
        blocks.add(position, moving);
        if (previous == null) {
            tombstones.remove(moving.getId());
        } else {
            tombstones.put(moving.getId(), previous);
        }
    }

    int restoredPosition(String blockId) {
        return tombstones.containsKey(blockId)
                ? positionAfter(tombstones.get(blockId), blocks.size())
                : blocks.size();
    }

    void replaceAll(List<Block> next) {
        Set<String> kept = new HashSet<>();
        next.forEach(block -> kept.add(block.getId()));
        String previous = START;
        for (Block block : blocks) {
            if (!kept.contains(block.getId())) {
                tombstones.put(block.getId(), previous);
            }
            previous = block.getId();
        }
        kept.forEach(tombstones::remove);
        blocks.clear();
        blocks.addAll(next);
        dropDanglingMarks();
    }

    private void dropDanglingMarks() {
        Set<String> present = new HashSet<>();
        blocks.forEach(block -> present.add(block.getId()));
        blocks.replaceAll(block -> block.getConflictOfBlockId().isEmpty() || present.contains(block.getConflictOfBlockId())
                ? block
                : block.toBuilder().clearConflictOfBlockId().clearConflictAuthorUserId().build());
    }
}
