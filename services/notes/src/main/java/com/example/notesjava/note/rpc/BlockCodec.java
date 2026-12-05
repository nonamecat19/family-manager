package com.example.notesjava.note.rpc;

import com.example.notesjava.note.merge.NoteMerge;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.util.JsonFormat;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

public final class BlockCodec {

    private static final JsonFormat.Parser PARSER = JsonFormat.parser().ignoringUnknownFields();
    private static final JsonFormat.Printer PRINTER = JsonFormat.printer()
            .omittingInsignificantWhitespace()
            .alwaysPrintFieldsWithNoPresence();

    private BlockCodec() {
    }

    public static String encode(List<Block> blocks) {
        List<String> parts = new ArrayList<>(blocks.size());
        for (Block block : blocks) {
            try {
                parts.add(PRINTER.print(block));
            } catch (InvalidProtocolBufferException ex) {
                throw new IllegalStateException("blocks cannot be written as JSON", ex);
            }
        }
        return "[" + String.join(",", parts) + "]";
    }

    public static List<Block> decode(String json, String fallbackContent) {
        if (json == null || json.isBlank()) {
            return fromPlainText(fallbackContent);
        }

        List<Block> blocks = new ArrayList<>();
        for (String object : splitObjects(json)) {
            Block.Builder builder = Block.newBuilder();
            try {
                PARSER.merge(object, builder);
            } catch (InvalidProtocolBufferException ex) {
                return fromPlainText(fallbackContent);
            }
            blocks.add(builder.build());
        }
        AtomicInteger next = new AtomicInteger();
        return blocks.isEmpty()
                ? fromPlainText(fallbackContent)
                : NoteMerge.identified(blocks, () -> "l" + next.incrementAndGet());
    }

    public static List<Block> fromPlainText(String content) {
        if (content == null || content.isBlank()) {
            return List.of();
        }
        List<Block> blocks = new ArrayList<>();
        int index = 0;
        for (String line : content.split("\n", -1)) {
            if (line.isBlank()) {
                continue;
            }
            blocks.add(Block.newBuilder()
                    .setId("b" + (++index))
                    .setType(BlockType.BLOCK_TYPE_PARAGRAPH)
                    .setText(line)
                    .build());
        }
        return blocks;
    }

    public static List<Block> rewrite(List<Block> existing, String content) {
        List<Block> unused = new ArrayList<>(existing);
        Set<String> ids = new HashSet<>();
        existing.forEach(block -> ids.add(block.getId()));
        List<Block> result = new ArrayList<>();
        List<String> lines = content == null ? List.of() : List.of(content.split("\n", -1));
        int next = 0;
        int following = 0;
        int at = 0;
        while (at < lines.size()) {
            Block match = unchanged(existing.subList(following, existing.size()), unused, lines.subList(at, lines.size()));
            if (match != null) {
                unused.remove(match);
                result.add(match);
                following = existing.indexOf(match) + 1;
                at += linesOf(match).size();
                continue;
            }
            String line = lines.get(at++);
            if (line.isBlank()) {
                continue;
            }
            String id;
            do {
                id = "r" + (++next);
            } while (!ids.add(id));
            result.add(Block.newBuilder()
                    .setId(id)
                    .setType(BlockType.BLOCK_TYPE_PARAGRAPH)
                    .setText(line)
                    .build());
        }
        Block previous = null;
        for (Block block : existing) {
            if (block.getText().isBlank()) {
                result.add(previous == null ? 0 : result.indexOf(previous) + 1, block);
                previous = block;
            } else if (result.contains(block)) {
                previous = block;
            }
        }
        return result;
    }

    private static Block unchanged(List<Block> after, List<Block> unused, List<String> lines) {
        Block expected = after.stream()
                .filter(block -> !block.getText().isBlank())
                .findFirst()
                .orElse(null);
        Block longest = unused.stream()
                .filter(block -> !block.getText().isBlank() && startsWith(lines, block))
                .max(Comparator.comparingInt(block -> linesOf(block).size()))
                .orElse(null);
        boolean inOrder = longest != null && expected != null && unused.contains(expected)
                && startsWith(lines, expected) && linesOf(expected).size() == linesOf(longest).size();
        return inOrder ? expected : longest;
    }

    private static boolean startsWith(List<String> lines, Block block) {
        List<String> own = linesOf(block);
        return own.size() <= lines.size() && lines.subList(0, own.size()).equals(own);
    }

    private static List<String> linesOf(Block block) {
        return List.of(block.getText().split("\n", -1));
    }

    public static String toPlainText(List<Block> blocks) {
        StringBuilder sb = new StringBuilder();
        for (Block block : blocks) {
            if (block.getText().isBlank()) {
                continue;
            }
            if (!sb.isEmpty()) {
                sb.append('\n');
            }
            sb.append(block.getText());
        }
        return sb.toString();
    }

    public static String preview(List<Block> blocks) {
        return preview(toPlainText(blocks));
    }

    public static String preview(String raw) {
        String text = raw.replace('\n', ' ').trim();
        if (text.codePointCount(0, text.length()) <= 120) {
            return text;
        }
        return text.substring(0, text.offsetByCodePoints(0, 119)) + "…";
    }

    public static int taskTotal(List<Block> blocks) {
        return (int) blocks.stream().filter(b -> b.getType() == BlockType.BLOCK_TYPE_TODO).count();
    }

    public static int taskDone(List<Block> blocks) {
        return (int) blocks.stream()
                .filter(b -> b.getType() == BlockType.BLOCK_TYPE_TODO && b.getChecked())
                .count();
    }

    private static List<String> splitObjects(String json) {
        List<String> objects = new ArrayList<>();
        int depth = 0;
        int start = -1;
        boolean inString = false;
        boolean escaped = false;

        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (c == '\\') {
                    escaped = true;
                } else if (c == '"') {
                    inString = false;
                }
                continue;
            }
            switch (c) {
                case '"' -> inString = true;
                case '{' -> {
                    if (depth == 0) {
                        start = i;
                    }
                    depth++;
                }
                case '}' -> {
                    depth--;
                    if (depth == 0 && start >= 0) {
                        objects.add(json.substring(start, i + 1));
                        start = -1;
                    }
                }
                default -> {
                }
            }
        }
        return objects;
    }
}
