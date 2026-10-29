package com.example.notesjava.note.rpc;

import com.example.notesjava.attachment.Attachments;
import com.example.notesjava.group.domain.Group;
import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.domain.NoteActivity;
import com.example.notesjava.note.domain.NoteComment;
import com.example.notesjava.note.service.NoteVersions;
import com.example.notesjava.share.domain.Share;
import com.example.notesjava.share.service.NoteAccess;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.Message;
import com.google.protobuf.Timestamp;
import com.google.protobuf.util.JsonFormat;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsResponse;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.CommentAddedEvent;
import com.nnc.familymanager.notes.v1.Formatting;
import com.nnc.familymanager.notes.v1.ListNoteChangesResponse;
import com.nnc.familymanager.notes.v1.ListNotesResponse;
import com.nnc.familymanager.notes.v1.Mark;
import com.nnc.familymanager.notes.v1.MarkType;
import com.nnc.familymanager.notes.v1.NoteConflict;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import com.nnc.familymanager.notes.v1.NoteSharedEvent;
import com.nnc.familymanager.notes.v1.NoteSort;
import com.nnc.familymanager.notes.v1.SearchHit;
import com.nnc.familymanager.notes.v1.SearchResponse;
import com.nnc.familymanager.notes.v1.ShareSubject;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DateTimeException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class WireGoldenRecorder {

    private static final Path TESTDATA = Path.of("internal", "convert", "testdata");
    private static final long RANDOM_SEED = 0x0015_0016L;
    private static final int RANDOM_CASES = 300;

    private static final JsonFormat.Printer WIRE = JsonFormat.printer()
            .omittingInsignificantWhitespace()
            .alwaysPrintFieldsWithNoPresence();
    private static final JsonFormat.Parser PARSER = JsonFormat.parser().ignoringUnknownFields();

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final JsonNodeFactory NODES = JsonNodeFactory.instance;

    private static final UUID FAMILY = UUID.fromString("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f60");
    private static final UUID OWNER = UUID.fromString("0c9a1b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d");
    private static final UUID OTHER = UUID.fromString("1d0b2c3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e");

    private static final String[] PIECES = {
            "a", "b", "Z", "0", " ", "  ", "\n", "\t", "\r", "\u000b", "\f", "\u0001", "\u001f", "\u007f",
            "\"", "\\", "/", "<", ">", "&", "=", "'", "{", "}", "[", "]", ":", ",", " ", " ",
            " ", " ", " ", "　", " ", "\u0085", "é", "ід", "при",
            "😀", "👨‍👩‍👧", "🇺🇦", "é", "﻿", "​", "milk", "x\ny", "\\u0041", "ÿ",
    };

    private static String b64(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }

    private static String blocksB64(List<Block> blocks) {
        return b64(com.nnc.familymanager.notes.v1.Note.newBuilder().addAllBlocks(blocks).build().toByteArray());
    }

    private static Block block(String id, BlockType type, String text) {
        return Block.newBuilder().setId(id).setType(type).setText(text).build();
    }

    private static String randomText(Random random, int max) {
        StringBuilder sb = new StringBuilder();
        int n = random.nextInt(max + 1);
        for (int i = 0; i < n; i++) {
            sb.append(PIECES[random.nextInt(PIECES.length)]);
        }
        return sb.toString();
    }

    private static Block randomBlock(Random random, int index) {
        Block.Builder b = Block.newBuilder();
        if (random.nextInt(4) != 0) {
            b.setId(random.nextInt(6) == 0 ? "l1" : "b" + index);
        }
        int type = random.nextInt(10);
        b.setTypeValue(type == 9 ? 42 : type);
        b.setText(randomText(random, 12));
        if (random.nextBoolean()) {
            b.setChecked(true);
        }
        if (random.nextInt(3) == 0) {
            b.setLevel(random.nextInt(7) - 1);
        }
        if (random.nextInt(4) == 0) {
            b.setImageUrl("https://img.example/" + randomText(random, 3));
        }
        if (random.nextInt(4) == 0) {
            b.setLanguage(randomText(random, 2));
        }
        if (random.nextInt(2) == 0) {
            b.setRevision(random.nextInt(1000) - 3);
        }
        if (random.nextInt(5) == 0) {
            b.setConflictOfBlockId("b" + random.nextInt(5));
            b.setConflictAuthorUserId(OTHER.toString());
        }
        if (random.nextInt(6) == 0) {
            b.setConflictOfTitle(true);
        }
        if (random.nextInt(3) == 0) {
            Formatting.Builder f = Formatting.newBuilder();
            int marks = random.nextInt(4);
            for (int i = 0; i < marks; i++) {
                Mark.Builder m = Mark.newBuilder()
                        .setTypeValue(random.nextInt(7))
                        .setStart(random.nextInt(10))
                        .setEnd(random.nextInt(20));
                if (random.nextBoolean()) {
                    m.setUrl("https://x.example/?a=1&b=<" + randomText(random, 2) + ">");
                }
                f.addMarks(m);
            }
            b.setFormatting(f);
        }
        if (random.nextInt(4) == 0) {
            b.setTaskId(String.valueOf(random.nextInt(100000)));
        }
        return b.build();
    }

    private static List<Block> randomBlocks(Random random) {
        List<Block> blocks = new ArrayList<>();
        int n = random.nextInt(6);
        for (int i = 0; i < n; i++) {
            blocks.add(randomBlock(random, i + 1));
        }
        return blocks;
    }

    private static ObjectNode decodeCase(String name, String json, String fallback) {
        ObjectNode c = NODES.objectNode();
        c.put("name", name);
        c.put("json", json);
        c.put("fallback", fallback);
        List<Block> decoded = BlockCodec.decode(json, fallback);
        c.put("blocks", blocksB64(decoded));
        c.put("encoded", BlockCodec.encode(decoded));
        c.put("plain", BlockCodec.toPlainText(decoded));
        c.put("preview", BlockCodec.preview(decoded));
        c.put("taskTotal", BlockCodec.taskTotal(decoded));
        c.put("taskDone", BlockCodec.taskDone(decoded));
        return c;
    }

    private static ObjectNode rewriteCase(String name, List<Block> existing, String content) {
        ObjectNode c = NODES.objectNode();
        c.put("name", name);
        c.put("existing", blocksB64(existing));
        c.put("content", content);
        c.put("result", blocksB64(BlockCodec.rewrite(existing, content)));
        return c;
    }

    private static String blocks() {
        ObjectNode root = NODES.objectNode();
        Random random = new Random(RANDOM_SEED);

        ArrayNode encode = NODES.arrayNode();
        List<List<Block>> fixed = List.of(
                List.of(),
                List.of(Block.getDefaultInstance()),
                List.of(block("b1", BlockType.BLOCK_TYPE_HEADING, "Shopping"),
                        block("b2", BlockType.BLOCK_TYPE_TODO, "milk").toBuilder().setChecked(true).build()),
                List.of(block("b1", BlockType.BLOCK_TYPE_PARAGRAPH, "a {\"tricky\"} } value <&>='")),
                List.of(block("b1", BlockType.BLOCK_TYPE_PARAGRAPH, "bold").toBuilder()
                        .setFormatting(Formatting.newBuilder()).build()),
                List.of(block("b1", BlockType.BLOCK_TYPE_PARAGRAPH, "link here").toBuilder()
                        .setFormatting(Formatting.newBuilder()
                                .addMarks(Mark.newBuilder().setType(MarkType.MARK_TYPE_LINK).setStart(5).setEnd(9)
                                        .setUrl("https://e.example/?q=1&r=2"))
                                .addMarks(Mark.newBuilder().setTypeValue(99)))
                        .build()),
                List.of(Block.newBuilder().setTypeValue(77).setLevel(-5).setRevision(Integer.MIN_VALUE)
                        .setText("\u0000\u001f\u007f  😀").build()));
        for (List<Block> blocks : fixed) {
            encode.add(encodeCase(blocks));
        }
        for (int i = 0; i < RANDOM_CASES; i++) {
            encode.add(encodeCase(randomBlocks(random)));
        }
        root.set("encode", encode);

        ArrayNode decode = NODES.arrayNode();
        decode.add(decodeCase("null json, null fallback", null, null));
        decode.add(decodeCase("null json, legacy text", null, "first line\n\nsecond line"));
        decode.add(decodeCase("blank json", " \n\t", "legacy\n  \n x\n　\nlast"));
        decode.add(decodeCase("empty array", "[]", ""));
        decode.add(decodeCase("empty array falls back", "[]", "fallback"));
        decode.add(decodeCase("malformed", "{not json at all", "legacy body"));
        decode.add(decodeCase("one bad object falls back", "[{\"id\":\"a\"},{\"id\":5x}]", "x"));
        decode.add(decodeCase("no objects", "[1,2,3]", "plain"));
        decode.add(decodeCase("garbage between objects", "junk{\"id\":\"a\",\"text\":\"one\"}junk{\"text\":\"two\"}]",
                null));
        decode.add(decodeCase("missing and duplicate ids",
                "[{\"text\":\"a\"},{\"id\":\"l1\",\"text\":\"b\"},{\"id\":\"l1\",\"text\":\"c\"},{\"id\":\"\"},"
                        + "{\"id\":\"l2\"},{\"id\":\"x\"},{\"id\":\"x\"}]", null));
        decode.add(decodeCase("unknown fields and enum names",
                "[{\"id\":\"a\",\"mystery\":{\"x\":[1,{\"y\":\"}\"}]},\"type\":\"BLOCK_TYPE_NOPE\"},"
                        + "{\"id\":\"b\",\"type\":3,\"checked\":true},{\"id\":\"c\",\"type\":\"BLOCK_TYPE_TODO\"},"
                        + "{\"id\":\"d\",\"type\":57}]", null));
        decode.add(decodeCase("proto names and string numbers",
                "[{\"id\":\"a\",\"image_url\":\"u\",\"level\":\"3\",\"revision\":4.0,\"task_id\":\"9\","
                        + "\"conflict_of_title\":true,\"formatting\":{\"marks\":[{\"type\":\"MARK_TYPE_BOLD\","
                        + "\"start\":1,\"end\":2}]}}]", null));
        decode.add(decodeCase("escaped braces and quotes",
                "[{\"id\":\"a\",\"text\":\"a {\\\"tricky\\\"} } \\\\\"}, {\"id\":\"b\",\"text\":\"\\u003c\\u00e9\\n\"}]",
                null));
        decode.add(decodeCase("null values", "[{\"id\":null,\"text\":null,\"formatting\":null}]", null));
        decode.add(decodeCase("whitespace json", "[ {\n \"id\" : \"a\" ,\n \"text\":\"x\"\n} ]", null));
        decode.add(decodeCase("legacy text with blank-looking lines",
                null, "​\n﻿\n\u0085\n\u001c\n\u000b\na\r\nb"));
        for (int i = 0; i < RANDOM_CASES; i++) {
            List<Block> blocks = randomBlocks(random);
            String json = BlockCodec.encode(blocks);
            decode.add(decodeCase("random " + i, json, randomText(random, 6)));
        }
        root.set("decode", decode);

        ArrayNode rewrite = NODES.arrayNode();
        Block intro = block("intro", BlockType.BLOCK_TYPE_PARAGRAPH, "intro");
        Block code = block("code", BlockType.BLOCK_TYPE_CODE, "first\n\nsecond\n");
        Block todo = block("todo", BlockType.BLOCK_TYPE_TODO, "buy\nmilk").toBuilder().setChecked(true).build();
        List<Block> existing = List.of(intro, code, todo);
        String content = BlockCodec.toPlainText(existing);
        rewrite.add(rewriteCase("unchanged", existing, content));
        rewrite.add(rewriteCase("edited and added", existing, content.replace("intro", "changed") + "\nadded"));
        Block single = block("single", BlockType.BLOCK_TYPE_PARAGRAPH, "x");
        Block pair = block("pair", BlockType.BLOCK_TYPE_CODE, "x\ny");
        rewrite.add(rewriteCase("reorder keeps pair", List.of(single, pair), "x\ny\nx"));
        rewrite.add(rewriteCase("null content", existing, null));
        rewrite.add(rewriteCase("empty content", existing, ""));
        Block blank = block("blank", BlockType.BLOCK_TYPE_DIVIDER, "");
        Block spaces = block("spaces", BlockType.BLOCK_TYPE_IMAGE, "  ");
        rewrite.add(rewriteCase("blank blocks stay", List.of(blank, intro, spaces, code), "intro\nnew\nfirst\n\nsecond\n"));
        rewrite.add(rewriteCase("ids r1 taken", List.of(block("r1", BlockType.BLOCK_TYPE_PARAGRAPH, "old")),
                "a\nb\nold"));
        rewrite.add(rewriteCase("duplicate texts", List.of(block("a", BlockType.BLOCK_TYPE_PARAGRAPH, "x"),
                block("b", BlockType.BLOCK_TYPE_PARAGRAPH, "x")), "x\nx\nx"));
        for (int i = 0; i < RANDOM_CASES; i++) {
            List<Block> blocks = BlockCodec.decode(BlockCodec.encode(randomBlocks(random)), null);
            StringBuilder text = new StringBuilder();
            List<String> lines = new ArrayList<>(List.of(BlockCodec.toPlainText(blocks).split("\n", -1)));
            int edits = random.nextInt(4);
            for (int e = 0; e < edits && !lines.isEmpty(); e++) {
                int at = random.nextInt(lines.size());
                switch (random.nextInt(4)) {
                    case 0 -> lines.remove(at);
                    case 1 -> lines.add(at, randomText(random, 3));
                    case 2 -> lines.set(at, randomText(random, 3));
                    default -> lines.add(lines.remove(at));
                }
            }
            text.append(String.join("\n", lines));
            rewrite.add(rewriteCase("random " + i, blocks, text.toString()));
        }
        root.set("rewrite", rewrite);

        ArrayNode preview = NODES.arrayNode();
        List<String> raws = new ArrayList<>(List.of("", " \n x \n ", "x".repeat(119), "x".repeat(120),
                "x".repeat(121), "😀".repeat(130), "\u0001\u0002 trimmed \u001f", " nbsp kept ",
                "　ideographic　", "a\r\nb", "é".repeat(200)));
        for (int i = 0; i < 60; i++) {
            raws.add(randomText(random, 80));
        }
        for (String raw : raws) {
            ObjectNode c = NODES.objectNode();
            c.put("raw", raw);
            c.put("preview", BlockCodec.preview(raw));
            preview.add(c);
        }
        root.set("preview", preview);
        return JSON.writerWithDefaultPrettyPrinter().writeValueAsString(root) + "\n";
    }

    private static ObjectNode encodeCase(List<Block> blocks) {
        ObjectNode c = NODES.objectNode();
        c.put("blocks", blocksB64(blocks));
        c.put("json", BlockCodec.encode(blocks));
        return c;
    }

    private static Note note(long id, String title, Instant created, Instant updated) {
        Note note = Note.of(FAMILY, title, "", null);
        ReflectionTestUtils.setField(note, "id", id);
        ReflectionTestUtils.setField(note, "createdAt", created);
        ReflectionTestUtils.setField(note, "updatedAt", updated);
        return note;
    }

    private static String token(String raw) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    private static String padded(String raw) {
        return Base64.getUrlEncoder().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    private static String cursors() {
        ObjectNode root = NODES.objectNode();
        ArrayNode noteEncode = NODES.arrayNode();
        Instant[] instants = {
                Instant.ofEpochSecond(0), Instant.ofEpochSecond(1765280130L, 123_000_000),
                Instant.ofEpochSecond(1765280130L, 123_456_000), Instant.ofEpochSecond(1765280130L, 1_000),
                Instant.ofEpochSecond(1765280130L, 100_000_000), Instant.ofEpochSecond(-1L, 500_000_000),
                Instant.ofEpochSecond(253402300799L, 999_999_000), Instant.ofEpochSecond(-62135596800L),
        };
        String[] titles = {"", "Shopping", "a:b:c", "ідея 😀", "x".repeat(255), "=+/_-"};
        long[] ids = {1, 42, Long.MAX_VALUE};
        int k = 0;
        for (NoteSort sort : List.of(NoteSort.NOTE_SORT_UNSPECIFIED, NoteSort.NOTE_SORT_UPDATED,
                NoteSort.NOTE_SORT_CREATED, NoteSort.NOTE_SORT_TITLE)) {
            for (Instant at : instants) {
                String title = titles[k % titles.length];
                long id = ids[k % ids.length];
                k++;
                Note n = note(id, title, at, at.plusSeconds(k));
                NoteCursor cursor = NoteCursor.after(sort, n);
                ObjectNode c = NODES.objectNode();
                c.put("sort", sort.getNumber());
                c.put("id", String.valueOf(id));
                c.put("title", title);
                c.put("createdSeconds", at.getEpochSecond());
                c.put("createdNanos", at.getNano());
                c.put("updatedSeconds", at.plusSeconds(k).getEpochSecond());
                c.put("updatedNanos", at.getNano());
                c.put("value", cursor.value());
                c.put("token", cursor.encode());
                noteEncode.add(c);
            }
        }
        root.set("noteEncode", noteEncode);

        String inner = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("2026-12-09T10:15:30.123456Z".getBytes(StandardCharsets.UTF_8));
        String titleInner = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("Shopping".getBytes(StandardCharsets.UTF_8));
        List<String> tokens = new ArrayList<>(List.of(
                "", "nonsense", "!!!", token("1:5:" + inner), padded("1:5:" + inner), token("2:5:" + inner),
                token("0:5:" + inner), token("3:5:" + titleInner), token("3:5:" + titleInner + "="),
                token("3:5:"), token("3:5"), token("3::" + titleInner), token("3:+5:" + titleInner),
                token("3:-5:" + titleInner), token("+3:5:" + titleInner), token("03:5:" + titleInner),
                token("٣:5:" + titleInner), token("3:٥١:" + titleInner),
                token("3:9223372036854775808:" + titleInner), token("3: 5:" + titleInner),
                token("4:5:" + titleInner), token("-1:5:" + titleInner), token("1:5:" + titleInner),
                token("1:5:" + token("2026-12-09T10:15:30Z")), token("1:5:" + token("2026-12-09T10:15Z")),
                token("1:5:" + token("2026-12-09T10:15:30+02:00")), token("1:5:" + token("2026-12-09T10:15:30.1234567891Z")),
                token("1:5:" + token("2026-12-09t10:15:30z")), token("1:5:" + token("2026-12-09T10:15:30,5Z")),
                token("1:5:" + token("2026-12-09T23:59:60Z")), token("1:5:" + token("2026-02-30T10:15:30Z")),
                token("1:5:" + token("+12026-12-09T10:15:30Z")), token("1:5:" + token("2026-12-09T10:15:30+02")),
                token("1:5:" + token("2026-12-09T10:15:30+02:00:30")), token("1:5:" + token("2026-12-09T24:00:00Z")),
                token("1:5:" + token("0000-01-01T00:00:00Z")), token("1:5:" + token("-0001-01-01T00:00:00Z")),
                token("1:5:" + token("2026-12-09T10:15:30.Z")), token("3:5:" + titleInner + ":extra"),
                token("3:5:" + titleInner) + "\n", token("3:5:" + titleInner).substring(0, 5) + "\n"
                        + token("3:5:" + titleInner).substring(5),
                token("3:5:" + titleInner) + "=", token("3:5:" + titleInner).replace('-', '+'),
                token("3:5:" + Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[]{(byte) 0xff, 'a'})),
                Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[]{'3', ':', '5', ':', (byte) 0xc3})));
        ArrayNode noteDecode = NODES.arrayNode();
        for (String t : tokens) {
            for (NoteSort requested : List.of(NoteSort.NOTE_SORT_UNSPECIFIED, NoteSort.NOTE_SORT_UPDATED,
                    NoteSort.NOTE_SORT_CREATED, NoteSort.NOTE_SORT_TITLE)) {
                ObjectNode c = NODES.objectNode();
                c.put("token", t);
                c.put("requested", requested.getNumber());
                try {
                    NoteCursor cursor = NoteCursor.decode(t, requested);
                    c.put("ok", true);
                    c.put("sort", cursor.sort().getNumber());
                    c.put("value", cursor.value());
                    c.put("id", String.valueOf(cursor.id()));
                    if (cursor.sort() != NoteSort.NOTE_SORT_TITLE) {
                        Instant at = Instant.parse(cursor.value());
                        c.put("atSeconds", at.getEpochSecond());
                        c.put("atNanos", at.getNano());
                    }
                } catch (IllegalArgumentException ex) {
                    c.put("ok", false);
                }
                noteDecode.add(c);
            }
        }
        root.set("noteDecode", noteDecode);

        ArrayNode changeEncode = NODES.arrayNode();
        long[][] numbers = {{0, 0, 0}, {5, 9, 1765280130L}, {Long.MAX_VALUE, Long.MAX_VALUE, -1}, {-3, 7, -62135596800L}};
        for (long[] n : numbers) {
            ChangeCursor cursor = new ChangeCursor(FAMILY, OWNER, n[0], n[1], Instant.ofEpochSecond(n[2], 999));
            ObjectNode c = NODES.objectNode();
            c.put("family", FAMILY.toString());
            c.put("user", OWNER.toString());
            c.put("after", String.valueOf(n[0]));
            c.put("caughtUp", String.valueOf(n[1]));
            c.put("caughtUpAt", String.valueOf(n[2]));
            c.put("token", cursor.encode());
            changeEncode.add(c);
        }
        root.set("changeEncode", changeEncode);

        String f = FAMILY.toString();
        String o = OWNER.toString();
        List<String> changeTokens = new ArrayList<>(List.of(
                "", "nonsense", token(f + "|" + o + "|1|2|3"), padded(f + "|" + o + "|1|2|3"),
                token(f.toUpperCase() + "|" + o + "|1|2|3"), token("0-0-0-0-0|" + o + "|1|2|3"),
                token("1-2-3-4-5|" + o + "|1|2|3"), token("+1-2-3-4-5|" + o + "|1|2|3"),
                token("123456789-1-1-1-1|" + o + "|1|2|3"), token("1-2-3-4|" + o + "|1|2|3"),
                token("1-2-3-4-5-6|" + o + "|1|2|3"), token("--1-2-3|" + o + "|1|2|3"),
                token("6f1d0a526b8e4c439a2e2f1c3d4e5f60|" + o + "|1|2|3"),
                token("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f6g|" + o + "|1|2|3"),
                token("6f1d0a52-6b8e-4c43-9a2e-2f1c3d4e5f600|" + o + "|1|2|3"),
                token("1-2-3-4-ffffffffffffffff|" + o + "|1|2|3"),
                token("1-2-3-4-1ffffffffffff|" + o + "|1|2|3"),
                token("-1-2-3-4-5|" + o + "|1|2|3"),
                token("1-2-3-4-|" + o + "|1|2|3"),
                token(f + "|" + o + "|1|2"), token(f + "|" + o + "|1|2|3|"), token(f + "|" + o + "|1|2|"),
                token(f + "|" + o + "|+1|-2|٣"), token(f + "|" + o + "|1|2|9223372036854775807"),
                token(f + "|" + o + "|1|2|31556889864403199"), token(f + "|" + o + "|1|2|31556889864403200"),
                token(f + "|" + o + "|1|2|-31557014167219200"), token(f + "|" + o + "|1|2|-31557014167219201"),
                token(f + "|" + o + "|x|2|3"), token(f + "|" + o + "|1|2|3") + "\n",
                token(f + "|" + o + "|1|2|3") + "="));
        ArrayNode changeDecode = NODES.arrayNode();
        for (String t : changeTokens) {
            ObjectNode c = NODES.objectNode();
            c.put("token", t);
            try {
                ChangeCursor cursor = ChangeCursor.decode(t);
                c.put("ok", true);
                c.put("family", cursor.familyId().toString());
                c.put("user", cursor.userId().toString());
                c.put("after", String.valueOf(cursor.after()));
                c.put("caughtUp", String.valueOf(cursor.caughtUp()));
                c.put("caughtUpAt", String.valueOf(cursor.caughtUpAt().getEpochSecond()));
            } catch (IllegalArgumentException | DateTimeException ex) {
                c.put("ok", false);
            }
            changeDecode.add(c);
        }
        root.set("changeDecode", changeDecode);

        ArrayNode instantParse = NODES.arrayNode();
        String[] texts = {"2026-12-09T10:15:30Z","+2026-12-09T10:15:30Z","12026-12-09T10:15:30Z","+12026-12-09T10:15:30Z","-2026-12-09T10:15:30Z",
  "202-12-09T10:15:30Z","2026-1-09T10:15:30Z","2026-12-9T10:15:30Z","2026-12-09T1:15:30Z","2026-12-09T10:15:3Z",
  "2026-12-09T10:15:30+0200","2026-12-09T10:15:30+02:0","2026-12-09T10:15:30+2:00","2026-12-09T10:15:30+02:00:3","2026-12-09T10:15:30+020030",
  "2026-12-09T10:15:30-00:00","2026-12-09T10:15:30+18:00","2026-12-09T10:15:30+18:01","2026-12-09T10:15:30+19","2026-12-09T10:15:30+02:60",
  "2026-12-09T10:15:60Z","2026-12-09T23:59:60.5Z","2026-12-09T23:59:60+01:00","2026-12-09T22:59:60-01:00","2026-12-09T24:00:01Z","2026-12-09T24:00:00.000Z",
  "2026-12-31T24:00:00Z","2026-12-09T10:60:00Z","2026-12-09T25:00:00Z","2026-02-29T00:00:00Z","2024-02-29T00:00:00Z","1900-02-29T00:00:00Z",
  "2026-12-09T10:15:30.1Z","2026-12-09T10:15:30.123456789Z","2026-12-09 10:15:30Z","2026-12-09T10:15:30","2026-12-09T10:15:30ZZ","2026-12-09T10:15:30Z ",
  " 2026-12-09T10:15:30Z","2026-12-09T10:15:30UTC","2026-12-09T10:15:30+02:00Z","1000000000-12-31T23:59:59Z","+1000000000-12-31T23:59:59Z","+1000000001-01-01T00:00:00Z",
  "-1000000000-01-01T00:00:00Z","-999999999-01-01T00:00:00Z","+0000-01-01T00:00:00Z","-0000-01-01T00:00:00Z","0000-00-01T00:00:00Z","2026-13-01T00:00:00Z",
  "2026-12-00T00:00:00Z","2026-12-09T10:15:30.+01:00","2026-12-09T10:15:30.000000000Z","٢026-12-09T10:15:30Z","2026-12-09T10:15:30− 02:00",
  "2026-12-09T10:15:30+02:00:00","2026-12-09T10:15:30+00","2026-12-09T10:15:30-18:00","+99999-12-09T10:15:30Z","2026-12-09T10:15:30+1",
"2026-12-09T10:15:30+02","2026-12-09T10:15:30+0200","2026-12-09T10:15:30+020030","2026-12-09T10:15:30+02:00","2026-12-09T10:15:30+02:00:30","2026-12-09T10:15:30+0200:30","2026-12-09T10:15:30+02:0030","2026-12-09T10:15:30+02:","2026-12-09T10:15:30+02:00:","2026-12-09T10:15:30+023","2026-12-09T10:15:30+02003","2026-12-09T10:15:30+02:003","2026-12-09T10:15:30+0260","2026-12-09T10:15:30+02:60","2026-12-09T10:15:30+0059","2026-12-09T10:15:30+23:59","2026-12-09T10:15:30+23","2026-12-09T10:15:30+24","2026-12-09T10:15:30+60","2026-12-09T10:15:30-0","2026-12-09T10:15:30+02:00:60","2026-12-09T10:15:30+020060","2026-12-09T10:15:30Z","2026-12-09T10:15:30z","2026-12-09T10:15:30+00:00:00","2026-12-09T10:15:30-18:00:00","2026-12-09T10:15:30-18:00:01","2026-12-09T10:15:30+1800","2026-12-09T10:15:30+17:59:59","2026-12-09T10:15:30.5+02","2026-12-09T10:15:30.5z"};
        for (String text : texts) {
            ObjectNode c = NODES.objectNode();
            c.put("text", text);
            try {
                Instant at = Instant.parse(text);
                c.put("ok", true);
                c.put("seconds", at.getEpochSecond());
                c.put("nanos", at.getNano());
            } catch (DateTimeException ex) {
                c.put("ok", false);
            }
            instantParse.add(c);
        }
        root.set("instantParse", instantParse);

        ArrayNode instantFormat = NODES.arrayNode();
        long[][] moments = {{0, 0}, {1, 1}, {1765280130L, 123_000_000}, {1765280130L, 123_456_000},
                {1765280130L, 123_456_789}, {1765280100L, 0}, {-1, 999_999_999}, {-62135596800L, 0},
                {-62167219200L, 0}, {-62167219201L, 0}, {-62198755200L, 5_000}, {-210866803200L, 0},
                {-210898425600L, 0}, {253402300799L, 999_999_000}, {253402300800L, 0}, {317366331330L, 0},
                {9224318016000L, 0}, {-377705116800L, 0}, {-377705116801L, 0}, {-315569520000L - 62167219200L, 0},
                {31556889864403199L, 999_999_999}, {-31557014167219200L, 0}};
        for (long[] m : moments) {
            ObjectNode c = NODES.objectNode();
            c.put("seconds", m[0]);
            c.put("nanos", m[1]);
            c.put("text", Instant.ofEpochSecond(m[0], m[1]).toString());
            instantFormat.add(c);
        }
        root.set("instantFormat", instantFormat);
        return JSON.writerWithDefaultPrettyPrinter().writeValueAsString(root) + "\n";
    }

    private static ObjectNode instant(Instant at) {
        if (at == null) {
            return null;
        }
        ObjectNode o = NODES.objectNode();
        o.put("seconds", at.getEpochSecond());
        o.put("nanos", at.getNano());
        return o;
    }

    private static String uuid(UUID id) {
        return id == null ? null : id.toString();
    }

    private static ObjectNode mapped(String kind, String name, ObjectNode input, Message proto) {
        ObjectNode c = NODES.objectNode();
        c.put("kind", kind);
        c.put("name", name);
        c.set("input", input);
        c.put("binary", b64(proto.toByteArray()));
        try {
            c.put("json", WIRE.print(proto));
        } catch (InvalidProtocolBufferException ex) {
            throw new IllegalStateException(ex);
        }
        return c;
    }

    private static <T> T entity(T entity, long id, long version, Instant created, Instant updated) {
        ReflectionTestUtils.setField(entity, "id", id);
        ReflectionTestUtils.setField(entity, "version", version);
        ReflectionTestUtils.setField(entity, "createdAt", created);
        ReflectionTestUtils.setField(entity, "updatedAt", updated);
        return entity;
    }

    private static ObjectNode shareInput(Share share) {
        ObjectNode s = NODES.objectNode();
        s.put("id", share.getId());
        s.put("noteId", share.getNoteId());
        s.put("notebookId", share.getNotebookId());
        s.put("subject", share.getSubject());
        s.put("memberUserId", uuid(share.getMemberUserId()));
        s.put("permission", share.getPermission());
        s.put("grantedByUserId", uuid(share.getGrantedByUserId()));
        s.set("createdAt", instant(share.getCreatedAt()));
        return s;
    }

    private static String mapper() {
        ArrayNode cases = NODES.arrayNode();
        Instant created = Instant.ofEpochSecond(1765280130L, 123_456_000);
        Instant updated = Instant.ofEpochSecond(1765290130L, 0);
        Instant deleted = Instant.ofEpochSecond(1765295130L, 100_000_000);

        Share member = entity(Share.forNote(FAMILY, 7L, OTHER, Share.EDIT, OWNER), 3, 0, created, updated);
        Share family = entity(Share.forNotebook(FAMILY, 9L, null, Share.VIEW, OWNER), 4, 1, null, null);
        Share odd = entity(Share.forNote(FAMILY, 7L, OTHER, (short) 9, OWNER), 5, 0, created, updated);
        ReflectionTestUtils.setField(odd, "subject", (short) 7);
        ReflectionTestUtils.setField(family, "subject", Share.FAMILY);
        for (Share share : List.of(member, family, odd)) {
            cases.add(mapped("share", "share " + share.getId(), shareInput(share), NotesMapper.toProto(share)));
        }

        Group home = entity(Group.home(FAMILY, "Inbox", OWNER), 9, 2, created, updated);
        Group bare = entity(Group.of(FAMILY, "Bare <&>"), 10, 0, null, null);
        Group plain = entity(Group.of(FAMILY, "Plain"), 11, 0, created, updated);
        ReflectionTestUtils.setField(plain, "ownerUserId", OWNER);
        long[] counts = {0, 3, 2_147_483_648L};
        int g = 0;
        for (Group group : List.of(home, bare, plain)) {
            ObjectNode in = NODES.objectNode();
            in.put("id", group.getId());
            in.put("familyId", uuid(group.getFamilyId()));
            in.put("ownerUserId", uuid(group.getOwnerUserId()));
            in.put("title", group.getTitle());
            in.set("createdAt", instant(group.getCreatedAt()));
            in.set("updatedAt", instant(group.getUpdatedAt()));
            in.put("noteCount", counts[g]);
            cases.add(mapped("notebook", "notebook " + group.getId(), in, NotesMapper.toProto(group, counts[g])));
            g++;
        }

        record NoteSpec(String name, String title, String blocks, String content, Group group, Instant deletedAt,
                        UUID editor, boolean archived, int titleRevision, boolean canEdit, boolean shared,
                        List<Share> shares, boolean starred, boolean timestamps) {
        }
        String blocksJson = BlockCodec.encode(List.of(
                block("b1", BlockType.BLOCK_TYPE_HEADING, "Plan"),
                block("b2", BlockType.BLOCK_TYPE_TODO, "one").toBuilder().setChecked(true).build(),
                block("", BlockType.BLOCK_TYPE_TODO, "two"),
                block("b2", BlockType.BLOCK_TYPE_PARAGRAPH, "x".repeat(130))));
        List<NoteSpec> specs = List.of(
                new NoteSpec("full", "Plan <b>", blocksJson, "ignored", home, null, OTHER, false, 3, true, true,
                        List.of(member, family), true, true),
                new NoteSpec("legacy content", "Legacy", null, "first\n\nsecond", null, null, null, true, 0, true,
                        false, List.of(), false, true),
                new NoteSpec("trashed", "", "[]", "", plain, deleted, null, false, 0, true, false, List.of(), false,
                        false),
                new NoteSpec("malformed blocks", "M", "{broken", "fallback text", null, null, OWNER, false, 1, false,
                        true, List.of(odd), false, true),
                new NoteSpec("empty", "", null, null, null, null, null, false, 0, false, false, List.of(), false,
                        true));
        long id = 100;
        for (NoteSpec spec : specs) {
            Note n = Note.of(FAMILY, spec.title(), spec.content(), spec.group());
            entity(n, ++id, id * 3, spec.timestamps() ? created : null, spec.timestamps() ? updated : null);
            ReflectionTestUtils.setField(n, "blocks", spec.blocks());
            ReflectionTestUtils.setField(n, "content", spec.content());
            ReflectionTestUtils.setField(n, "deletedAt", spec.deletedAt());
            ReflectionTestUtils.setField(n, "lastEditedByUserId", spec.editor());
            ReflectionTestUtils.setField(n, "archived", spec.archived());
            ReflectionTestUtils.setField(n, "titleRevision", spec.titleRevision());
            if (spec.name().equals("empty")) {
                ReflectionTestUtils.setField(n, "ownerUserId", null);
            } else {
                ReflectionTestUtils.setField(n, "ownerUserId", OWNER);
            }
            NoteAccess access = new NoteAccess(true, spec.canEdit(), false, spec.shared(), spec.shares());
            ObjectNode in = NODES.objectNode();
            in.put("id", n.getId());
            in.put("familyId", uuid(n.getFamilyId()));
            in.put("ownerUserId", uuid(n.getOwnerUserId()));
            in.put("title", n.getTitle());
            in.put("titleRevision", n.getTitleRevision());
            in.put("lastEditedByUserId", uuid(n.getLastEditedByUserId()));
            in.put("blocks", n.getBlocks());
            in.put("content", n.getContent());
            in.put("archived", n.isArchived());
            in.put("version", n.getVersion());
            in.set("deletedAt", instant(n.getDeletedAt()));
            in.set("createdAt", instant(n.getCreatedAt()));
            in.set("updatedAt", instant(n.getUpdatedAt()));
            in.put("groupId", spec.group() == null ? null : spec.group().getId());
            in.put("starred", spec.starred());
            in.put("canEdit", spec.canEdit());
            in.put("shared", spec.shared());
            ArrayNode shares = NODES.arrayNode();
            spec.shares().forEach(share -> shares.add(shareInput(share)));
            in.set("shares", shares);
            cases.add(mapped("note", spec.name(), in, NotesMapper.toProto(n, access, spec.starred())));
        }

        List<NoteVersions.Version> versions = List.of(
                new NoteVersions.Version(1, 101, OWNER, OTHER, "v1", blocksJson, created),
                new NoteVersions.Version(2, 101, null, null, "", "", Instant.ofEpochSecond(0)),
                new NoteVersions.Version(3, 101, OTHER, OWNER, "bad", "{nope", deleted));
        for (NoteVersions.Version version : versions) {
            for (boolean withBlocks : List.of(false, true)) {
                ObjectNode in = NODES.objectNode();
                in.put("id", version.id());
                in.put("noteId", version.noteId());
                in.put("authorUserId", uuid(version.authorUserId()));
                in.put("editorUserId", uuid(version.editorUserId()));
                in.put("title", version.title());
                in.put("blocks", version.blocks());
                in.set("createdAt", instant(version.createdAt()));
                in.put("withBlocks", withBlocks);
                cases.add(mapped("version", "version " + version.id() + " " + withBlocks, in,
                        NotesMapper.toProto(version, withBlocks)));
            }
        }

        NoteComment comment = entity(NoteComment.of(FAMILY, 101L, OTHER, "Looks <good> & 'fine'"), 50, 0, created,
                updated);
        NoteComment resolved = entity(NoteComment.of(FAMILY, 101L, null, ""), 51, 0, null, null);
        ReflectionTestUtils.setField(resolved, "resolved", true);
        for (NoteComment c : List.of(comment, resolved)) {
            ObjectNode in = NODES.objectNode();
            in.put("id", c.getId());
            in.put("noteId", c.getNoteId());
            in.put("authorUserId", uuid(c.getAuthorUserId()));
            in.put("body", c.getBody());
            in.put("resolved", c.isResolved());
            in.set("createdAt", instant(c.getCreatedAt()));
            cases.add(mapped("comment", "comment " + c.getId(), in, NotesMapper.toProto(c)));
        }

        NoteActivity edited = entity(NoteActivity.of(FAMILY, 101L, OWNER, 2, "detail  "), 60, 0, created,
                updated);
        NoteActivity unknown = entity(NoteActivity.of(FAMILY, 101L, null, 99, ""), 61, 0, null, null);
        for (NoteActivity a : List.of(edited, unknown)) {
            ObjectNode in = NODES.objectNode();
            in.put("id", a.getId());
            in.put("noteId", a.getNoteId());
            in.put("actorUserId", uuid(a.getActorUserId()));
            in.put("kind", a.getKind());
            in.put("detail", a.getDetail());
            in.set("createdAt", instant(a.getCreatedAt()));
            cases.add(mapped("activity", "activity " + a.getId(), in, NotesMapper.toProto(a)));
        }

        Attachments.Attachment attachment = new Attachments.Attachment(70, FAMILY, 101L, OTHER, "receipt \"1\".pdf",
                "application/pdf", 12345, "k", null, created, true);
        ObjectNode in = NODES.objectNode();
        in.put("id", attachment.id());
        in.put("noteId", attachment.noteId());
        in.put("uploadedByUserId", uuid(attachment.uploadedBy()));
        in.put("fileName", attachment.fileName());
        in.put("contentType", attachment.contentType());
        in.put("sizeBytes", attachment.sizeBytes());
        in.set("createdAt", instant(attachment.createdAt()));
        cases.add(mapped("attachment", "attachment 70", in, NotesMapper.toProto(attachment)));

        ObjectNode root = NODES.objectNode();
        root.set("cases", cases);
        return JSON.writerWithDefaultPrettyPrinter().writeValueAsString(root) + "\n";
    }

    private static ObjectNode wireCase(String name, Message message) {
        ObjectNode c = NODES.objectNode();
        c.put("name", name);
        c.put("type", message.getDescriptorForType().getFullName());
        c.put("binary", b64(message.toByteArray()));
        try {
            String json = WIRE.print(message);
            c.put("json", json);
            Message.Builder parsed = message.newBuilderForType();
            PARSER.merge(json, parsed);
            assertThat(parsed.build()).isEqualTo(message);
        } catch (InvalidProtocolBufferException ex) {
            throw new IllegalStateException(ex);
        }
        return c;
    }

    private static Timestamp ts(long seconds, int nanos) {
        return Timestamp.newBuilder().setSeconds(seconds).setNanos(nanos).build();
    }

    private static String wire() {
        ArrayNode cases = NODES.arrayNode();
        Random random = new Random(RANDOM_SEED + 1);
        cases.add(wireCase("empty list notes", ListNotesResponse.getDefaultInstance()));
        cases.add(wireCase("empty note", com.nnc.familymanager.notes.v1.Note.getDefaultInstance()));
        cases.add(wireCase("timestamps", com.nnc.familymanager.notes.v1.Note.newBuilder()
                .setCreatedAt(ts(0, 0)).setUpdatedAt(ts(1765280130L, 1_000)).setDeletedAt(ts(-62135596800L, 1))
                .setVersion(Long.MIN_VALUE).build()));
        cases.add(wireCase("max timestamp", com.nnc.familymanager.notes.v1.Note.newBuilder()
                .setCreatedAt(ts(253402300799L, 999_999_999)).setUpdatedAt(ts(1, 10_000_000)).build()));
        cases.add(wireCase("changes", ListNoteChangesResponse.newBuilder().setNextCursor("abc").setHasMore(true)
                .addRemovedNoteIds("5").addRemovedNotebookIds("6").build()));
        cases.add(wireCase("ops", ApplyNoteOpsResponse.newBuilder()
                .setNote(com.nnc.familymanager.notes.v1.Note.newBuilder().setId("1").setTitle("t"))
                .addConflicts(NoteConflict.newBuilder().setOpId("o1").setKindValue(1).setBlockId("b1"))
                .addConflicts(NoteConflict.newBuilder().setKindValue(55))
                .build()));
        cases.add(wireCase("search", SearchResponse.newBuilder()
                .addHits(SearchHit.newBuilder().setNoteId("1").setSnippet("<mark>")).build()));
        cases.add(wireCase("shared event", NoteSharedEvent.newBuilder().setFamilyId(FAMILY.toString())
                .setNoteId("7").setShareId("3").setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(OTHER.toString()).setSharedByUserId(OWNER.toString())
                .setOccurredAt(ts(1765280130L, 123_456_789)).build()));
        cases.add(wireCase("comment event", CommentAddedEvent.newBuilder().setFamilyId(FAMILY.toString())
                .setNoteId("7").setCommentId("9").setAuthorUserId(OTHER.toString())
                .setNoteOwnerUserId(OWNER.toString()).setOccurredAt(ts(1765280130L, 0)).build()));
        for (int i = 0; i < RANDOM_CASES; i++) {
            com.nnc.familymanager.notes.v1.Note.Builder note = com.nnc.familymanager.notes.v1.Note.newBuilder()
                    .setId(String.valueOf(random.nextLong()))
                    .setTitle(randomText(random, 8))
                    .addAllBlocks(randomBlocks(random))
                    .setStarred(random.nextBoolean())
                    .setVersion(random.nextLong())
                    .setTaskTotal(random.nextInt())
                    .setPreview(randomText(random, 5));
            if (random.nextBoolean()) {
                note.setCreatedAt(ts(random.nextLong(0, 253402300800L), random.nextInt(1_000_000_000)));
            }
            if (random.nextBoolean()) {
                note.setUpdatedAt(ts(random.nextLong(-62135596800L, 0), random.nextInt(1000) * 1000));
            }
            cases.add(wireCase("random " + i, ListNotesResponse.newBuilder().addNotes(note)
                    .setNextPageToken(randomText(random, 3)).build()));
        }
        ObjectNode root = NODES.objectNode();
        root.set("cases", cases);
        return JSON.writerWithDefaultPrettyPrinter().writeValueAsString(root) + "\n";
    }

    @Test
    void wireGoldensMatchTheJavaCodecs() throws IOException {
        boolean record = "1".equals(System.getenv("WIRE_GOLDENS_RECORD"));
        Map<String, String> fixtures = new LinkedHashMap<>();
        fixtures.put("blocks.json", blocks());
        fixtures.put("cursors.json", cursors());
        fixtures.put("mapper.json", mapper());
        fixtures.put("wire.json", wire());
        if (record) {
            Files.createDirectories(TESTDATA);
            for (Map.Entry<String, String> entry : fixtures.entrySet()) {
                Files.writeString(TESTDATA.resolve(entry.getKey()), entry.getValue(), StandardCharsets.UTF_8);
            }
        }
        try (Stream<Path> files = Files.list(TESTDATA)) {
            assertThat(files.map(path -> path.getFileName().toString()).filter(name -> name.endsWith(".json")))
                    .as("fixtures on disk; re-record with WIRE_GOLDENS_RECORD=1")
                    .containsExactlyInAnyOrderElementsOf(fixtures.keySet());
        }
        for (Map.Entry<String, String> entry : fixtures.entrySet()) {
            assertThat(Files.readString(TESTDATA.resolve(entry.getKey()), StandardCharsets.UTF_8))
                    .as(entry.getKey() + "; re-record with WIRE_GOLDENS_RECORD=1")
                    .isEqualTo(entry.getValue());
        }
    }
}
