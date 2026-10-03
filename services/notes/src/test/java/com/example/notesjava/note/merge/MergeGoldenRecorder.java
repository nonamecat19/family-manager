package com.example.notesjava.note.merge;

import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.DeleteBlockOp;
import com.nnc.familymanager.notes.v1.Formatting;
import com.nnc.familymanager.notes.v1.InsertBlockOp;
import com.nnc.familymanager.notes.v1.Mark;
import com.nnc.familymanager.notes.v1.MarkType;
import com.nnc.familymanager.notes.v1.MoveBlockOp;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.SetCheckedOp;
import com.nnc.familymanager.notes.v1.SetTitleOp;
import com.nnc.familymanager.notes.v1.UpdateBlockOp;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Consumer;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class MergeGoldenRecorder {

    private static final Path TESTDATA = Path.of("internal", "merge", "testdata");
    private static final int RANDOM_CASES = 420;
    private static final long RANDOM_SEED = 0x0015_0019L;

    private sealed interface Step permits Apply, Replace, Identified, Link, Clean {
    }

    private record Apply(String author, List<NoteOp> ops, Map<String, NoteMerge.Applied> remembered)
            implements Step {
    }

    private record Replace(String title, List<Block> blocks, boolean keepIncomingMarks) implements Step {
    }

    private record Identified(List<Block> blocks) implements Step {
    }

    private record Link(String blockId, String taskId) implements Step {
    }

    private record Clean(String text, Formatting formatting) implements Step {
    }

    private static final class Run {

        private final NoteDocument document;
        private int generated;
        private final Map<String, Map<String, NoteMerge.Applied>> remembered = new HashMap<>();
        private final List<Object> inputs = new ArrayList<>();
        private final List<Object> outputs = new ArrayList<>();

        private Run(NoteDocument document) {
            this.document = document;
        }

        private String nextId() {
            return "g" + (++generated);
        }

        private NoteDocument snapshot() {
            return new NoteDocument(document.title(), document.titleRevision(), document.sequence(),
                    document.blocks(), document.tombstones());
        }

        private void run(Step step) {
            inputs.add(stepInput(step));
            Map<String, Object> out = new LinkedHashMap<>();
            switch (step) {
                case Apply apply -> {
                    Map<String, NoteMerge.Applied> mine = remembered.computeIfAbsent(apply.author(),
                            author -> new HashMap<>());
                    mine.putAll(apply.remembered());
                    NoteMerge merge = new NoteMerge(document, apply.author(), this::nextId, new HashMap<>(mine));
                    List<Object> applied = new ArrayList<>();
                    String error = null;
                    for (NoteOp op : apply.ops()) {
                        try {
                            applied.add(applied(merge.apply(op)));
                        } catch (RuntimeException ex) {
                            error = errorName(ex);
                            break;
                        }
                    }
                    if (error == null) {
                        mine.putAll(merge.fresh());
                    }
                    out.put("applied", applied);
                    out.put("error", error);
                    Map<String, Object> fresh = new LinkedHashMap<>();
                    new TreeMap<>(merge.fresh()).forEach((id, value) -> fresh.put(id, applied(value)));
                    out.put("fresh", fresh);
                }
                case Replace replace -> {
                    String error = null;
                    try {
                        NoteMerge.replace(document, replace.title(), replace.blocks(), replace.keepIncomingMarks(),
                                this::nextId);
                    } catch (RuntimeException ex) {
                        error = errorName(ex);
                    }
                    out.put("error", error);
                }
                case Identified identified -> out.put("blocks",
                        NoteMerge.identified(identified.blocks(), this::nextId).stream()
                                .map(MergeGoldenRecorder::block).toList());
                case Link link -> {
                    String error = null;
                    try {
                        NoteMerge.link(document, link.blockId(), link.taskId());
                    } catch (RuntimeException ex) {
                        error = errorName(ex);
                    }
                    out.put("error", error);
                }
                case Clean clean -> out.put("formatting",
                        formatting(InlineFormatting.clean(clean.text(), clean.formatting())));
            }
            out.put("document", document(document));
            outputs.add(out);
        }
    }

    private static String errorName(RuntimeException ex) {
        return switch (ex) {
            case IndexOutOfBoundsException ignored -> "missing";
            case NullPointerException ignored -> "null";
            case IllegalArgumentException ignored -> "invalid";
            default -> throw ex;
        };
    }

    private static final class Case {

        private final String category;
        private final String name;
        private String title = "Note";
        private int titleRevision;
        private int sequence = -1;
        private final List<Block> blocks = new ArrayList<>();
        private final Map<String, String> tombstones = new LinkedHashMap<>();
        private final List<Step> steps = new ArrayList<>();
        private Consumer<Run> generator;

        private Case(String category, String name) {
            this.category = category;
            this.name = name;
        }

        Case title(String value, int revision) {
            title = value;
            titleRevision = revision;
            return this;
        }

        Case sequence(int value) {
            sequence = value;
            return this;
        }

        Case blocks(Block... values) {
            blocks.addAll(List.of(values));
            return this;
        }

        Case tomb(String id, String after) {
            tombstones.put(id, after);
            return this;
        }

        Case apply(String author, NoteOp... ops) {
            steps.add(new Apply(author, List.of(ops), Map.of()));
            return this;
        }

        Case applyRemembering(String author, Map<String, NoteMerge.Applied> remembered, NoteOp... ops) {
            steps.add(new Apply(author, List.of(ops), remembered));
            return this;
        }

        Case replace(String value, boolean keep, Block... values) {
            steps.add(new Replace(value, List.of(values), keep));
            return this;
        }

        Case identified(Block... values) {
            steps.add(new Identified(List.of(values)));
            return this;
        }

        Case link(String blockId, String taskId) {
            steps.add(new Link(blockId, taskId));
            return this;
        }

        Case clean(String text, Mark... marks) {
            steps.add(new Clean(text, Formatting.newBuilder().addAllMarks(List.of(marks)).build()));
            return this;
        }

        String fileName() {
            return category + "-" + name + ".json";
        }

        String record() {
            int seq = sequence;
            if (seq < 0) {
                seq = Math.max(titleRevision, blocks.stream().mapToInt(Block::getRevision).max().orElse(0));
            }
            NoteDocument document = new NoteDocument(title, titleRevision, seq, blocks, tombstones);
            Map<String, Object> input = new LinkedHashMap<>();
            input.put("document", document(document));
            Run run = new Run(document);
            if (generator != null) {
                generator.accept(run);
            } else {
                steps.forEach(run::run);
            }
            input.put("steps", run.inputs);
            Map<String, Object> expected = new LinkedHashMap<>();
            expected.put("steps", run.outputs);
            Map<String, Object> root = new LinkedHashMap<>();
            root.put("name", name);
            root.put("category", category);
            root.put("input", input);
            root.put("expected", expected);
            return Json.write(root);
        }
    }

    private static Object stepInput(Step step) {
        Map<String, Object> out = new LinkedHashMap<>();
        switch (step) {
            case Apply apply -> {
                out.put("kind", "apply");
                out.put("author", apply.author());
                Map<String, Object> remembered = new LinkedHashMap<>();
                new TreeMap<>(apply.remembered()).forEach((id, value) -> remembered.put(id, applied(value)));
                out.put("remembered", remembered);
                out.put("ops", apply.ops().stream().map(MergeGoldenRecorder::op).toList());
            }
            case Replace replace -> {
                out.put("kind", "replace");
                out.put("title", replace.title());
                out.put("keepIncomingMarks", replace.keepIncomingMarks());
                out.put("blocks", replace.blocks().stream().map(MergeGoldenRecorder::block).toList());
            }
            case Identified identified -> {
                out.put("kind", "identified");
                out.put("blocks", identified.blocks().stream().map(MergeGoldenRecorder::block).toList());
            }
            case Link link -> {
                out.put("kind", "link");
                out.put("blockId", link.blockId());
                out.put("taskId", link.taskId());
            }
            case Clean clean -> {
                out.put("kind", "clean");
                out.put("text", clean.text());
                out.put("formatting", formatting(clean.formatting()));
            }
        }
        return out;
    }

    private static Map<String, Object> document(NoteDocument document) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("title", document.title());
        out.put("titleRevision", document.titleRevision());
        out.put("sequence", document.sequence());
        out.put("blocks", document.blocks().stream().map(MergeGoldenRecorder::block).toList());
        Map<String, Object> tombstones = new LinkedHashMap<>();
        new TreeMap<>(document.tombstones()).forEach(tombstones::put);
        out.put("tombstones", tombstones);
        return out;
    }

    private static Map<String, Object> block(Block block) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", block.getId());
        out.put("type", block.getTypeValue());
        out.put("text", block.getText());
        out.put("checked", block.getChecked());
        out.put("level", block.getLevel());
        out.put("imageUrl", block.getImageUrl());
        out.put("language", block.getLanguage());
        out.put("revision", block.getRevision());
        out.put("conflictOfBlockId", block.getConflictOfBlockId());
        out.put("conflictAuthorUserId", block.getConflictAuthorUserId());
        out.put("conflictOfTitle", block.getConflictOfTitle());
        out.put("formatting", block.hasFormatting() ? formatting(block.getFormatting()) : null);
        out.put("taskId", block.getTaskId());
        return out;
    }

    private static Map<String, Object> formatting(Formatting formatting) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("marks", formatting.getMarksList().stream().map(mark -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("type", mark.getTypeValue());
            m.put("start", mark.getStart());
            m.put("end", mark.getEnd());
            m.put("url", mark.getUrl());
            return (Object) m;
        }).toList());
        return out;
    }

    private static Map<String, Object> op(NoteOp op) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("opId", op.getOpId());
        Map<String, Object> body = new LinkedHashMap<>();
        switch (op.getOpCase()) {
            case SET_TITLE -> {
                body.put("title", op.getSetTitle().getTitle());
                body.put("baseRevision", op.getSetTitle().getBaseRevision());
                out.put("setTitle", body);
            }
            case INSERT_BLOCK -> {
                body.put("block", block(op.getInsertBlock().getBlock()));
                body.put("afterBlockId", op.getInsertBlock().getAfterBlockId());
                out.put("insertBlock", body);
            }
            case UPDATE_BLOCK -> {
                body.put("block", block(op.getUpdateBlock().getBlock()));
                body.put("baseRevision", op.getUpdateBlock().getBaseRevision());
                out.put("updateBlock", body);
            }
            case SET_CHECKED -> {
                body.put("blockId", op.getSetChecked().getBlockId());
                body.put("checked", op.getSetChecked().getChecked());
                out.put("setChecked", body);
            }
            case MOVE_BLOCK -> {
                body.put("blockId", op.getMoveBlock().getBlockId());
                body.put("afterBlockId", op.getMoveBlock().getAfterBlockId());
                out.put("moveBlock", body);
            }
            case DELETE_BLOCK -> {
                body.put("blockId", op.getDeleteBlock().getBlockId());
                body.put("baseRevision", op.getDeleteBlock().getBaseRevision());
                out.put("deleteBlock", body);
            }
            case OP_NOT_SET -> {
            }
        }
        return out;
    }

    private static Map<String, Object> applied(NoteMerge.Applied applied) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("blockId", applied.blockId());
        out.put("baseBefore", applied.baseBefore());
        out.put("revisionAfter", applied.revisionAfter());
        out.put("kind", applied.kind() == null ? null : applied.kind().getNumber());
        out.put("newBlockId", applied.newBlockId());
        return out;
    }

    private static final class Json {

        static String write(Object value) {
            StringBuilder out = new StringBuilder();
            write(value, 0, out);
            return out.append('\n').toString();
        }

        private static void write(Object value, int indent, StringBuilder out) {
            switch (value) {
                case null -> out.append("null");
                case Boolean b -> out.append(b);
                case Integer i -> out.append(i);
                case String s -> string(s, out);
                case Map<?, ?> map -> {
                    if (map.isEmpty()) {
                        out.append("{}");
                        return;
                    }
                    out.append("{\n");
                    int i = 0;
                    for (Map.Entry<?, ?> entry : map.entrySet()) {
                        out.append("  ".repeat(indent + 1));
                        string((String) entry.getKey(), out);
                        out.append(": ");
                        write(entry.getValue(), indent + 1, out);
                        out.append(++i < map.size() ? ",\n" : "\n");
                    }
                    out.append("  ".repeat(indent)).append('}');
                }
                case List<?> list -> {
                    if (list.isEmpty()) {
                        out.append("[]");
                        return;
                    }
                    out.append("[\n");
                    for (int i = 0; i < list.size(); i++) {
                        out.append("  ".repeat(indent + 1));
                        write(list.get(i), indent + 1, out);
                        out.append(i + 1 < list.size() ? ",\n" : "\n");
                    }
                    out.append("  ".repeat(indent)).append(']');
                }
                default -> throw new IllegalArgumentException("cannot write " + value.getClass());
            }
        }

        private static void string(String value, StringBuilder out) {
            out.append('"');
            for (int i = 0; i < value.length(); i++) {
                char c = value.charAt(i);
                switch (c) {
                    case '"' -> out.append("\\\"");
                    case '\\' -> out.append("\\\\");
                    case '\n' -> out.append("\\n");
                    case '\r' -> out.append("\\r");
                    case '\t' -> out.append("\\t");
                    default -> {
                        if (c < 0x20) {
                            out.append(String.format("\\u%04x", (int) c));
                        } else if (Character.isSurrogate(c)
                                && !(Character.isHighSurrogate(c) && i + 1 < value.length()
                                && Character.isLowSurrogate(value.charAt(i + 1)))
                                && !(Character.isLowSurrogate(c) && i > 0
                                && Character.isHighSurrogate(value.charAt(i - 1)))) {
                            throw new IllegalArgumentException("lone surrogate in " + value);
                        } else {
                            out.append(c);
                        }
                    }
                }
            }
            out.append('"');
        }
    }

    private static Block.Builder typed(String id, BlockType type, String text) {
        return Block.newBuilder().setId(id).setType(type).setText(text);
    }

    private static Block p(String id, String text) {
        return typed(id, BlockType.BLOCK_TYPE_PARAGRAPH, text).build();
    }

    private static Block p(String id, String text, int revision) {
        return typed(id, BlockType.BLOCK_TYPE_PARAGRAPH, text).setRevision(revision).build();
    }

    private static Block todo(String id, String text, boolean checked, int revision) {
        return typed(id, BlockType.BLOCK_TYPE_TODO, text).setChecked(checked).setRevision(revision).build();
    }

    private static Block marked(Block block, Mark... marks) {
        return block.toBuilder().setFormatting(Formatting.newBuilder().addAllMarks(List.of(marks))).build();
    }

    private static Mark mark(MarkType type, int start, int end) {
        return Mark.newBuilder().setType(type).setStart(start).setEnd(end).build();
    }

    private static Mark mark(int type, int start, int end, String url) {
        return Mark.newBuilder().setTypeValue(type).setStart(start).setEnd(end).setUrl(url).build();
    }

    private static Mark link(int start, int end, String url) {
        return mark(MarkType.MARK_TYPE_LINK_VALUE, start, end, url);
    }

    private static Mark bold(int start, int end) {
        return mark(MarkType.MARK_TYPE_BOLD, start, end);
    }

    private static NoteOp ins(String opId, Block block, String after) {
        return NoteOp.newBuilder().setOpId(opId)
                .setInsertBlock(InsertBlockOp.newBuilder().setBlock(block).setAfterBlockId(after)).build();
    }

    private static NoteOp upd(String opId, Block block, int base) {
        return NoteOp.newBuilder().setOpId(opId)
                .setUpdateBlock(UpdateBlockOp.newBuilder().setBlock(block).setBaseRevision(base)).build();
    }

    private static NoteOp chk(String opId, String id, boolean checked) {
        return NoteOp.newBuilder().setOpId(opId)
                .setSetChecked(SetCheckedOp.newBuilder().setBlockId(id).setChecked(checked)).build();
    }

    private static NoteOp mov(String opId, String id, String after) {
        return NoteOp.newBuilder().setOpId(opId)
                .setMoveBlock(MoveBlockOp.newBuilder().setBlockId(id).setAfterBlockId(after)).build();
    }

    private static NoteOp del(String opId, String id, int base) {
        return NoteOp.newBuilder().setOpId(opId)
                .setDeleteBlock(DeleteBlockOp.newBuilder().setBlockId(id).setBaseRevision(base)).build();
    }

    private static NoteOp ttl(String opId, String title, int base) {
        return NoteOp.newBuilder().setOpId(opId)
                .setSetTitle(SetTitleOp.newBuilder().setTitle(title).setBaseRevision(base)).build();
    }

    private static Case c(String category, String name) {
        return new Case(category, name);
    }

    private static Case abc(String category, String name) {
        return c(category, name).blocks(p("a", "alpha", 1), p("b", "beta", 2), p("c", "gamma", 3));
    }

    private static List<Case> handCases() {
        List<Case> cases = new ArrayList<>();
        blockTypes(cases);
        formatting(cases);
        unicode(cases);
        conflicts(cases);
        deletes(cases);
        moves(cases);
        splitJoin(cases);
        inserts(cases);
        replays(cases);
        checks(cases);
        empties(cases);
        replaces(cases);
        misc(cases);
        return cases;
    }

    private static void blockTypes(List<Case> cases) {
        for (BlockType type : BlockType.values()) {
            if (type == BlockType.UNRECOGNIZED) {
                continue;
            }
            String slug = type.name().substring("BLOCK_TYPE_".length()).toLowerCase();
            Block inserted = typed("n", type, "new " + slug).setChecked(type == BlockType.BLOCK_TYPE_TODO)
                    .setLevel(type == BlockType.BLOCK_TYPE_HEADING ? 2 : 0)
                    .setImageUrl(type == BlockType.BLOCK_TYPE_IMAGE ? "https://img.example/a.png" : "")
                    .setLanguage(type == BlockType.BLOCK_TYPE_CODE ? "go" : "")
                    .setTaskId("ignored-task").setRevision(99).setConflictOfBlockId("x")
                    .setConflictAuthorUserId("y").setConflictOfTitle(true).build();
            Block changed = typed("a", type, "alpha as " + slug)
                    .setLevel(type == BlockType.BLOCK_TYPE_HEADING ? 3 : 0)
                    .setImageUrl(type == BlockType.BLOCK_TYPE_IMAGE ? "https://img.example/b.png" : "")
                    .setLanguage(type == BlockType.BLOCK_TYPE_CODE ? "kotlin" : "").build();
            cases.add(abc("block-type", slug).apply("alice", ins("o1", inserted, "a"), upd("o2", changed, 1)));
        }
        cases.add(abc("block-type", "type-only-change")
                .apply("alice", upd("o1", typed("a", BlockType.BLOCK_TYPE_HEADING, "alpha").setLevel(1).build(), 1)));
        cases.add(abc("block-type", "stale-type-only-change-applies-silently")
                .apply("alice", upd("o1", typed("a", BlockType.BLOCK_TYPE_QUOTE, "alpha").build(), 0)));
        cases.add(c("block-type", "image-url-differs-conflicts")
                .blocks(typed("i", BlockType.BLOCK_TYPE_IMAGE, "").setImageUrl("https://a/1.png").setRevision(4).build())
                .apply("alice", upd("o1", typed("i", BlockType.BLOCK_TYPE_IMAGE, "").setImageUrl("https://a/2.png")
                        .build(), 1)));
        cases.add(c("block-type", "divider-insert-and-delete")
                .blocks(p("a", "alpha", 1), typed("d", BlockType.BLOCK_TYPE_DIVIDER, "").setRevision(2).build())
                .apply("alice", ins("o1", typed("d2", BlockType.BLOCK_TYPE_DIVIDER, "").build(), "a"),
                        del("o2", "d", 2)));
        cases.add(abc("block-type", "unknown-type-insert-fails")
                .apply("alice", ins("o1", Block.newBuilder().setId("z").setTypeValue(42).setText("zed").build(), "a")));
        cases.add(abc("block-type", "unknown-type-update-fails")
                .apply("alice", chk("o0", "a", true),
                        upd("o1", Block.newBuilder().setId("a").setTypeValue(77).setText("alpha").build(), 1)));
        cases.add(c("block-type", "unknown-type-stored-survives")
                .blocks(Block.newBuilder().setId("a").setTypeValue(55).setText("odd").setRevision(1).build())
                .apply("alice", chk("o1", "a", true), mov("o2", "a", ""), ttl("o3", "T", 0)));
        cases.add(c("block-type", "unknown-type-replace-fails")
                .blocks(p("a", "alpha", 1))
                .replace("T", false, Block.newBuilder().setId("a").setTypeValue(31).setText("alpha").build()));
        cases.add(c("block-type", "todo-check-kept-across-update")
                .blocks(todo("t", "buy milk", true, 5))
                .apply("alice", upd("o1", todo("t", "buy oat milk", false, 0), 5)));
        cases.add(c("block-type", "todo-restore-takes-incoming-check")
                .blocks(p("a", "alpha", 1)).tomb("t", "a")
                .apply("alice", upd("o1", todo("t", "buy milk", true, 0), 3)));
    }

    private static void formatting(List<Case> cases) {
        String text = "Hello brave new world";
        cases.add(c("formatting", "every-mark-type").clean(text,
                bold(0, 5), mark(MarkType.MARK_TYPE_ITALIC, 6, 11), mark(MarkType.MARK_TYPE_STRIKETHROUGH, 12, 15),
                mark(MarkType.MARK_TYPE_CODE, 16, 21), link(0, 21, "https://example.com/x?y=1#z")));
        cases.add(c("formatting", "unspecified-and-unknown-types-dropped").clean(text,
                mark(0, 0, 5, ""), mark(6, 0, 5, ""), mark(99, 1, 2, ""), bold(1, 2)));
        cases.add(c("formatting", "url-cleared-on-non-link").clean(text,
                mark(MarkType.MARK_TYPE_BOLD_VALUE, 0, 5, "https://a"), mark(MarkType.MARK_TYPE_CODE_VALUE, 0, 5, "x")));
        cases.add(c("formatting", "link-schemes").clean(text,
                link(0, 1, "http://a"), link(0, 1, "HTTPS://A"), link(0, 1, "mailto:a@b.c"), link(0, 1, "tel:+380441234567"),
                link(0, 1, "MailTo:x"), link(0, 1, "TEL:1"), link(0, 1, "ftp://a"), link(0, 1, "javascript:alert(1)"),
                link(0, 1, "https:"), link(0, 1, ""), link(0, 1, "https://a b"), link(0, 1, "https://a\tb"),
                link(0, 1, "https://a\u0000b"), link(0, 1, "https://a\u0085b"), link(0, 1, "https://a​b"),
                link(0, 1, "https://a­b"), link(0, 1, "https://a﻿b"), link(0, 1, "https://a b"),
                link(0, 1, "https://a b"), link(0, 1, "https://a　b"), link(0, 1, "https://a\u000bb"),
                link(0, 1, "https://a\u001cb"), link(0, 1, "httpſ://a"), link(0, 1, "Ka:b"),
                link(0, 1, " https://a"), link(0, 1, "https://a "), link(0, 1, "https://😀"),
                link(0, 1, "https://󠀁"), link(0, 1, "https://𝅳"),
                link(0, 1, "https://xn--80ak6aa92e.com/шлях"), link(0, 1, "https://a؜b"),
                link(0, 1, "https://a⁦b"), link(0, 1, "https://a؀b"), link(0, 1, "https://a࣢b")));
        cases.add(c("formatting", "link-url-length").clean(text,
                link(0, 1, "https://" + "a".repeat(2040)), link(0, 2, "https://" + "a".repeat(2041)),
                link(0, 3, "https://" + "😀".repeat(1020)), link(0, 4, "https://" + "😀".repeat(1021))));
        cases.add(c("formatting", "clamping").clean(text,
                bold(-5, 3), bold(10, 500), bold(Integer.MIN_VALUE, Integer.MAX_VALUE), bold(30, 40), bold(5, 5),
                bold(7, 6), bold(-3, -1)));
        cases.add(c("formatting", "sorting-and-duplicates").clean(text,
                mark(MarkType.MARK_TYPE_ITALIC, 2, 4), bold(2, 4), bold(1, 9), bold(2, 3), bold(2, 4), bold(-1, 4),
                bold(0, 4), link(0, 4, "https://b"), link(0, 4, "https://a"), link(0, 4, "https://a"),
                link(0, 4, "https://～"), link(0, 4, "https://😀"), link(0, 4, "https://é"),
                link(0, 4, "HTTPS://a")));
        List<Mark> excluded = new ArrayList<>();
        for (int cp = 0; cp <= Character.MAX_CODE_POINT; cp++) {
            int type = Character.getType(cp);
            if (type == Character.FORMAT || type == Character.CONTROL) {
                excluded.add(link(0, 1, "https://a" + Character.toString(cp) + "b"));
            }
        }
        cases.add(c("formatting", "link-every-control-and-format-char").clean(text, excluded.toArray(Mark[]::new)));
        cases.add(c("formatting", "empty-text-drops-all").clean("", bold(0, 1), link(0, 3, "https://a")));
        cases.add(c("formatting", "no-marks").clean("abc"));
        Mark[] many = new Mark[640];
        for (int i = 0; i < many.length; i++) {
            many[i] = mark(1 + i % 4, i % 37, i % 37 + 1 + i % 5, "");
        }
        cases.add(c("formatting", "cap-500-with-duplicates").clean("x".repeat(50), many));
        Mark[] distinct = new Mark[600];
        for (int i = 0; i < distinct.length; i++) {
            distinct[i] = bold(599 - i, 600);
        }
        cases.add(c("formatting", "cap-500-keeps-first-sorted").clean("y".repeat(600), distinct));
        Mark[] links = new Mark[520];
        for (int i = 0; i < links.length; i++) {
            links[i] = link(0, 1, "https://example.com/" + (519 - i));
        }
        cases.add(c("formatting", "cap-500-links-by-url").clean("z", links));
        Block insertedMarks = marked(p("m", "bold and italic"), mark(MarkType.MARK_TYPE_ITALIC, 9, 15), bold(0, 4),
                bold(0, 4), bold(20, 30));
        cases.add(abc("formatting", "insert-cleans-marks").apply("alice", ins("o1", insertedMarks, "b")));
        cases.add(c("formatting", "insert-all-marks-invalid-drops-formatting")
                .apply("alice", ins("o1", marked(p("m", "abc"), bold(5, 9), mark(0, 0, 1, "")), "")));
        cases.add(c("formatting", "update-without-formatting-same-text-inherits")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", typed("a", BlockType.BLOCK_TYPE_QUOTE, "alpha beta").build(), 4)));
        cases.add(c("formatting", "update-without-formatting-new-text-drops")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", p("a", "alpha gamma"), 4)));
        cases.add(c("formatting", "update-empty-formatting-clears")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", marked(p("a", "alpha beta")), 4)));
        cases.add(c("formatting", "update-invalid-only-formatting-clears")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", marked(p("a", "alpha beta"), bold(40, 50)), 4)));
        cases.add(c("formatting", "stale-format-only-change-applies")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", marked(p("a", "alpha beta"), mark(MarkType.MARK_TYPE_ITALIC, 6, 10)), 1)));
        cases.add(c("formatting", "stale-same-marks-is-nothing")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", marked(p("a", "alpha beta"), bold(0, 5), bold(0, 5)), 1)));
        cases.add(c("formatting", "conflict-copy-keeps-incoming-marks")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", marked(p("a", "alpha delta"), link(6, 11, "https://d")), 2)));
        cases.add(c("formatting", "conflict-copy-without-marks-does-not-inherit")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", p("a", "alpha delta"), 2)));
        Block code = marked(typed("k", BlockType.BLOCK_TYPE_CODE, "val x = 1").setLanguage("kotlin").build(),
                bold(0, 3), link(4, 5, "https://k"), mark(MarkType.MARK_TYPE_CODE, 0, 9));
        cases.add(c("formatting", "code-block-insert-marks")
                .blocks(p("a", "alpha", 1))
                .apply("alice", ins("o1", code, "a")));
        cases.add(c("formatting", "code-block-update-marks")
                .blocks(typed("k", BlockType.BLOCK_TYPE_CODE, "val x = 1").setLanguage("kotlin").setRevision(2).build())
                .apply("alice", upd("o1", code, 2)));
        cases.add(c("formatting", "paragraph-to-code-keeps-marks")
                .blocks(marked(p("a", "alpha beta", 4), bold(0, 5)))
                .apply("alice", upd("o1", typed("a", BlockType.BLOCK_TYPE_CODE, "alpha beta").build(), 4)));
        cases.add(c("formatting", "code-block-replace-marks")
                .blocks(typed("k", BlockType.BLOCK_TYPE_CODE, "val x = 1").setRevision(2).build())
                .replace("T", false, code));
    }

    private static void unicode(List<Case> cases) {
        String emoji = "a😀b👍🏽c";
        cases.add(c("unicode", "marks-inside-surrogate-pairs").clean(emoji,
                bold(2, 3), bold(1, 2), bold(0, 2), bold(4, 6), bold(5, 8), bold(2, 2), bold(1, 8), bold(7, 9),
                link(2, 7, "https://😀")));
        cases.add(c("unicode", "flag-and-zwj").clean("🇺🇦 👨‍👩",
                bold(1, 3), bold(3, 4), bold(6, 7), bold(7, 8), bold(5, 10)));
        cases.add(c("unicode", "surrogate-at-edges").clean("😀", bold(0, 1), bold(1, 2), bold(1, 1),
                bold(0, 2)));
        cases.add(c("unicode", "cyrillic-offsets").clean("Привіт, світе! Ґанок їжак",
                bold(0, 6), mark(MarkType.MARK_TYPE_ITALIC, 8, 13), link(15, 20, "https://приклад.укр/шлях"),
                bold(20, 99)));
        cases.add(c("unicode", "combining-marks").clean("été", bold(0, 1), bold(1, 2), bold(3, 5)));
        cases.add(c("unicode", "cyrillic-concurrent-edit")
                .title("Список покупок", 1)
                .blocks(p("a", "Молоко", 2), p("b", "Хліб", 3))
                .apply("олена", upd("o1", p("a", "Молоко 2%"), 2), ttl("o2", "Покупки", 1))
                .apply("тарас", upd("o3", p("a", "Кефір"), 2), ttl("o4", "Магазин", 1)));
        cases.add(c("unicode", "emoji-ids-and-anchors")
                .blocks(p("😀", "smile", 1), p("я", "ya", 2))
                .apply("alice", ins("o1", p("👍", "thumb"), "😀"),
                        mov("o2", "я", ""), upd("o3", marked(p("😀", "😀 smile"), bold(0, 1)), 1)));
        cases.add(c("unicode", "emoji-marks-through-merge")
                .blocks(marked(p("a", emoji, 3), bold(1, 3)))
                .apply("alice", upd("o1", marked(p("a", emoji + "!"), bold(2, 4), bold(4, 5)), 3))
                .apply("bob", upd("o2", marked(p("a", "😀" + emoji), bold(0, 1)), 3)));
        cases.add(c("unicode", "tombstone-order-utf16")
                .blocks(p("～", "fullwidth", 1), p("😀", "emoji", 2), p("z", "zed", 3),
                        p("é", "e", 4))
                .apply("alice", del("o1", "～", 1), del("o2", "😀", 2), del("o3", "z", 3),
                        del("o4", "é", 4)));
        cases.add(c("unicode", "control-and-quote-text")
                .apply("alice", ins("o1", p("q", "say \"hi\"\\ \n\t\r\u0001\u001f\u007f "), "")));
    }

    private static void conflicts(List<Case> cases) {
        cases.add(abc("conflict", "two-authors-same-block")
                .apply("alice", upd("o1", p("b", "beta by alice"), 2))
                .apply("bob", upd("o2", p("b", "beta by bob"), 2)));
        cases.add(abc("conflict", "three-authors-same-block")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("carol", upd("o3", p("b", "carol"), 2)));
        cases.add(abc("conflict", "same-text-concurrent-is-nothing")
                .apply("alice", upd("o1", p("b", "same"), 2))
                .apply("bob", upd("o2", p("b", "same"), 2)));
        cases.add(abc("conflict", "author-edits-twice-in-batch-one-copy")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob 1"), 2), upd("o3", p("b", "bob 2"), 2),
                        upd("o4", p("b", "bob 3"), 2)));
        cases.add(abc("conflict", "author-edits-twice-across-batches-one-copy")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob 1"), 2))
                .apply("bob", upd("o3", p("b", "bob 2"), 2)));
        cases.add(abc("conflict", "chain-of-own-edits-no-copy")
                .apply("alice", upd("o1", p("b", "one"), 2), upd("o2", p("b", "two"), 2), upd("o3", p("b", "three"), 2)));
        cases.add(abc("conflict", "own-edits-after-other-then-copy")
                .apply("alice", upd("o1", p("b", "alice one"), 2))
                .apply("bob", upd("o2", p("b", "bob one"), 2))
                .apply("alice", upd("o3", p("b", "alice two"), 2)));
        cases.add(abc("conflict", "identical-copy-reused")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("bob", upd("o3", p("b", "bob"), 1)));
        cases.add(abc("conflict", "copy-edited-later-by-copy-author")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("bob", upd("o3", p("g1", "bob tidied"), 5)));
        cases.add(abc("conflict", "copy-resolved-by-delete")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("alice", del("o3", "g1", 5)));
        cases.add(abc("conflict", "original-deleted-drops-copy-marks")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("alice", del("o3", "b", 4)));
        cases.add(abc("conflict", "original-replaced-drops-copy-marks")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .replace("Note", false, p("a", "alpha"), p("g1", "bob"), p("c", "gamma")));
        cases.add(c("conflict", "title-two-authors")
                .title("Groceries", 4)
                .blocks(p("a", "alpha", 1))
                .apply("alice", ttl("o1", "Food", 4))
                .apply("bob", ttl("o2", "Shopping", 4))
                .apply("carol", ttl("o3", "Market", 4)));
        cases.add(c("conflict", "title-same-is-nothing")
                .title("Groceries", 4)
                .apply("alice", ttl("o1", "Groceries", 0), ttl("o2", "Groceries", 4)));
        cases.add(c("conflict", "title-stale-twice-one-copy")
                .title("Groceries", 4)
                .apply("alice", ttl("o1", "Food", 4))
                .apply("bob", ttl("o2", "Shop 1", 4), ttl("o3", "Shop 2", 4)));
        cases.add(c("conflict", "title-chain-then-stale")
                .title("A", 1)
                .apply("alice", ttl("o1", "B", 1), ttl("o2", "C", 1))
                .apply("bob", ttl("o3", "D", 1)));
        cases.add(c("conflict", "title-copy-on-empty-note")
                .title("", 0)
                .apply("alice", ttl("o1", "first", 0))
                .apply("bob", ttl("o2", "second", 0)));
        cases.add(abc("conflict", "edit-checked-copy")
                .blocks(todo("t", "milk", false, 4))
                .apply("alice", chk("o1", "t", true), upd("o2", todo("t", "oat milk", false, 0), 4))
                .apply("bob", upd("o3", todo("t", "soy milk", true, 0), 4)));
        cases.add(abc("conflict", "copy-of-copy")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("carol", upd("o3", p("g1", "carol on bob"), 1))
                .apply("dave", upd("o4", p("g1", "dave on bob"), 5)));
        cases.add(abc("conflict", "base-from-future")
                .apply("alice", upd("o1", p("a", "future"), 50), del("o2", "b", 50)));
        cases.add(abc("conflict", "negative-base")
                .apply("alice", upd("o1", p("a", "neg"), -1), ttl("o2", "neg", -1)));
        cases.add(c("conflict", "copy-position-after-moved-original")
                .blocks(p("a", "alpha", 1), p("b", "beta", 2), p("c", "gamma", 3), p("d", "delta", 4))
                .apply("alice", mov("o1", "b", "d"), upd("o2", p("b", "alice"), 2))
                .apply("bob", upd("o3", p("b", "bob"), 2)));
        cases.add(abc("conflict", "copy-then-original-edited-again-other-base")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .apply("bob", upd("o3", p("b", "bob again"), 4)));
    }

    private static void deletes(List<Case> cases) {
        cases.add(abc("delete", "current-base-removes").apply("alice", del("o1", "b", 2)));
        cases.add(abc("delete", "stale-base-ignored").apply("alice", del("o1", "b", 1)));
        cases.add(abc("delete", "edit-then-stale-delete")
                .apply("alice", upd("o1", p("b", "beta edited"), 2))
                .apply("bob", del("o2", "b", 2)));
        cases.add(abc("delete", "delete-then-edit-restores")
                .apply("alice", del("o1", "b", 2))
                .apply("bob", upd("o2", p("b", "beta edited"), 2)));
        cases.add(abc("delete", "delete-first-then-edit-restores-at-start")
                .apply("alice", del("o1", "a", 1))
                .apply("bob", upd("o2", p("a", "alpha edited"), 1)));
        cases.add(abc("delete", "delete-chain-then-restore")
                .apply("alice", del("o1", "b", 2), del("o2", "a", 1), del("o3", "c", 3))
                .apply("bob", upd("o4", p("b", "beta back"), 2), upd("o5", p("c", "gamma back"), 3)));
        cases.add(abc("delete", "delete-missing-is-nothing").apply("alice", del("o1", "zz", 0), del("o2", "", 0)));
        cases.add(abc("delete", "delete-twice").apply("alice", del("o1", "b", 2), del("o2", "b", 2)));
        cases.add(abc("delete", "own-edit-then-delete-in-batch")
                .apply("alice", upd("o1", p("b", "beta 2"), 2), del("o2", "b", 2)));
        cases.add(abc("delete", "insert-then-delete-in-batch")
                .apply("alice", ins("o1", p("n", "new"), "a"), del("o2", "n", 0)));
        cases.add(abc("delete", "restore-unknown-appends")
                .apply("alice", upd("o1", p("nowhere", "from nowhere"), 7)));
        cases.add(abc("delete", "restore-with-cyclic-tombstones")
                .tomb("x", "y").tomb("y", "x")
                .apply("alice", upd("o1", p("x", "cycle"), 1)));
        cases.add(abc("delete", "restore-through-tombstone-chain")
                .tomb("x", "y").tomb("y", "b")
                .apply("alice", upd("o1", p("x", "chain"), 1)));
        cases.add(abc("delete", "restore-tombstone-to-start")
                .tomb("x", "y").tomb("y", "")
                .apply("alice", upd("o1", p("x", "start"), 1)));
        cases.add(abc("delete", "delete-after-restore-same-batch")
                .apply("alice", del("o1", "b", 2))
                .apply("bob", upd("o2", p("b", "back"), 2), del("o3", "b", 2)));
        cases.add(abc("delete", "delete-check-move-on-deleted")
                .apply("alice", del("o1", "b", 2))
                .apply("bob", chk("o2", "b", true), mov("o3", "b", "c"), del("o4", "b", 2)));
    }

    private static void moves(List<Case> cases) {
        cases.add(abc("move", "after-last").apply("alice", mov("o1", "a", "c")));
        cases.add(abc("move", "to-start").apply("alice", mov("o1", "c", "")));
        cases.add(abc("move", "after-self-is-nothing").apply("alice", mov("o1", "b", "b")));
        cases.add(abc("move", "missing-block-is-nothing").apply("alice", mov("o1", "zz", "a")));
        cases.add(abc("move", "after-unknown-goes-to-end").apply("alice", mov("o1", "a", "zz")));
        cases.add(abc("move", "after-deleted-lands-where-it-was")
                .apply("alice", del("o1", "b", 2))
                .apply("bob", mov("o2", "c", "b")));
        cases.add(abc("move", "after-deleted-first-lands-at-start")
                .apply("alice", del("o1", "a", 1))
                .apply("bob", mov("o2", "c", "a")));
        cases.add(abc("move", "concurrent-moves-last-wins")
                .apply("alice", mov("o1", "a", "c"))
                .apply("bob", mov("o2", "a", "b")));
        cases.add(abc("move", "move-vs-edit")
                .apply("alice", mov("o1", "b", ""))
                .apply("bob", upd("o2", p("b", "beta by bob"), 2)));
        cases.add(abc("move", "edit-vs-move")
                .apply("bob", upd("o1", p("b", "beta by bob"), 2))
                .apply("alice", mov("o2", "b", "c")));
        cases.add(abc("move", "move-keeps-revision-no-sequence")
                .apply("alice", mov("o1", "a", "b"), mov("o2", "a", "c"), mov("o3", "a", "")));
        cases.add(abc("move", "move-after-own-tombstone-chain")
                .tomb("x", "c")
                .apply("alice", mov("o1", "a", "x")));
        cases.add(abc("move", "moved-block-had-tombstone")
                .tomb("a", "zz").tomb("b", "a")
                .apply("alice", mov("o1", "a", "c"), mov("o2", "c", "b")));
        cases.add(abc("move", "move-after-tombstone-pointing-to-self")
                .tomb("x", "a")
                .apply("alice", mov("o1", "a", "x")));
        cases.add(c("move", "reverse-five")
                .blocks(p("a", "1", 1), p("b", "2", 2), p("c", "3", 3), p("d", "4", 4), p("e", "5", 5))
                .apply("alice", mov("o1", "e", ""), mov("o2", "d", "e"), mov("o3", "c", "d"), mov("o4", "b", "c")));
        cases.add(abc("move", "move-renamed-block")
                .apply("alice", ins("o1", p("a", "dupe"), "c"), mov("o2", "a", ""), mov("o3", "b", "a")));
    }

    private static void splitJoin(List<Case> cases) {
        Block whole = marked(p("s", "first half second half", 5), bold(0, 5), mark(MarkType.MARK_TYPE_ITALIC, 11, 17),
                link(6, 22, "https://h"));
        cases.add(c("split-join", "split")
                .blocks(p("a", "alpha", 1), whole)
                .apply("alice", upd("o1", marked(p("s", "first half"), bold(0, 5), link(6, 10, "https://h")), 5),
                        ins("o2", marked(p("s2", "second half"), mark(MarkType.MARK_TYPE_ITALIC, 0, 6),
                                link(0, 11, "https://h")), "s")));
        cases.add(c("split-join", "join")
                .blocks(p("a", "alpha", 1), marked(p("x", "left ", 2), bold(0, 4)), marked(p("y", "right", 3),
                        mark(MarkType.MARK_TYPE_ITALIC, 0, 5)))
                .apply("alice", upd("o1", marked(p("x", "left right"), bold(0, 4),
                        mark(MarkType.MARK_TYPE_ITALIC, 5, 10)), 2), del("o2", "y", 3)));
        cases.add(c("split-join", "split-vs-concurrent-edit")
                .blocks(p("a", "alpha", 1), whole)
                .apply("bob", upd("o0", p("s", "first half second half!"), 5))
                .apply("alice", upd("o1", p("s", "first half"), 5), ins("o2", p("s2", "second half"), "s")));
        cases.add(c("split-join", "join-vs-concurrent-edit-of-joined")
                .blocks(p("x", "left ", 2), p("y", "right", 3))
                .apply("bob", upd("o0", p("y", "right!"), 3))
                .apply("alice", upd("o1", p("x", "left right"), 2), del("o2", "y", 3)));
        cases.add(c("split-join", "join-vs-concurrent-delete")
                .blocks(p("x", "left ", 2), p("y", "right", 3))
                .apply("bob", del("o0", "y", 3))
                .apply("alice", upd("o1", p("x", "left right"), 2), del("o2", "y", 3)));
        cases.add(c("split-join", "split-twice-same-anchor")
                .blocks(p("s", "one two three", 1))
                .apply("alice", upd("o1", p("s", "one"), 1), ins("o2", p("s2", "two three"), "s"),
                        upd("o3", p("s2", "two"), 0), ins("o4", p("s3", "three"), "s2")));
        cases.add(c("split-join", "split-surrogate-boundary")
                .blocks(marked(p("s", "ab😀cd", 1), bold(1, 4)))
                .apply("alice", upd("o1", marked(p("s", "ab😀"), bold(1, 3)), 1),
                        ins("o2", marked(p("t", "cd"), bold(0, 1)), "s")));
    }

    private static void inserts(List<Case> cases) {
        cases.add(abc("insert", "after-block").apply("alice", ins("o1", p("n", "new"), "a")));
        cases.add(abc("insert", "at-start").apply("alice", ins("o1", p("n", "new"), "")));
        cases.add(abc("insert", "after-unknown-goes-to-end").apply("alice", ins("o1", p("n", "new"), "zz")));
        cases.add(abc("insert", "without-id-renamed").apply("alice", ins("o1", p("", "anon"), "b"),
                ins("o2", p("", "anon 2"), "b")));
        cases.add(abc("insert", "existing-id-same-content-nothing").apply("alice", ins("o1", p("b", "beta"), "")));
        cases.add(abc("insert", "existing-id-other-content-renamed")
                .apply("alice", ins("o1", p("b", "other beta"), "c"), upd("o2", p("b", "edited copy"), 0),
                        ins("o3", p("after", "follows rename"), "b")));
        cases.add(abc("insert", "existing-id-same-text-other-type")
                .apply("alice", ins("o1", typed("b", BlockType.BLOCK_TYPE_HEADING, "beta").build(), "")));
        cases.add(abc("insert", "id-skips-taken-generated")
                .blocks(p("g1", "taken", 4)).tomb("g2", "a")
                .apply("alice", ins("o1", p("", "x"), ""), ins("o2", p("a", "dup"), "")));
        cases.add(abc("insert", "after-deleted-anchor")
                .apply("alice", del("o1", "b", 2))
                .apply("bob", ins("o2", p("n", "after gone"), "b")));
        cases.add(abc("insert", "after-deleted-anchor-chain")
                .apply("alice", del("o1", "b", 2), del("o2", "a", 1))
                .apply("bob", ins("o3", p("n", "after gone"), "b")));
        cases.add(abc("insert", "edit-before-insert-arrives")
                .apply("bob", upd("o2", p("fresh", "second"), 0))
                .apply("bob", ins("o1", p("fresh", "first"), "a")));
        cases.add(abc("insert", "reinsert-after-delete")
                .apply("alice", del("o1", "b", 2), ins("o2", p("b", "beta again"), "c")));
        cases.add(abc("insert", "insert-carries-check-not-task")
                .apply("alice", ins("o1", todo("t", "task", true, 40).toBuilder().setTaskId("tk").build(), "c")));
    }

    private static Map<String, NoteMerge.Applied> remembered(String opId, String blockId, Integer base,
                                                             Integer revision, NoteConflictKind kind, String newId) {
        return Map.of(opId, new NoteMerge.Applied(blockId, base, revision, kind, newId));
    }

    private static void replays(List<Case> cases) {
        cases.add(abc("replay", "same-batch-twice")
                .apply("alice", upd("o1", p("a", "A"), 1), ins("o2", p("n", "N"), "a"), del("o3", "c", 3),
                        ttl("o4", "T", 0), mov("o5", "b", ""))
                .apply("alice", upd("o1", p("a", "A"), 1), ins("o2", p("n", "N"), "a"), del("o3", "c", 3),
                        ttl("o4", "T", 0), mov("o5", "b", "")));
        cases.add(abc("replay", "same-op-in-one-batch")
                .apply("alice", upd("o1", p("a", "A"), 1), upd("o1", p("a", "A"), 1), ins("o2", p("", "x"), ""),
                        ins("o2", p("", "x"), "")));
        cases.add(abc("replay", "copy-replayed-then-extended")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob 1"), 2))
                .apply("bob", upd("o2", p("b", "bob 1"), 2), upd("o3", p("b", "bob 2"), 2)));
        cases.add(abc("replay", "title-copy-replayed-then-extended")
                .apply("alice", ttl("o1", "A", 0))
                .apply("bob", ttl("o2", "B1", 0))
                .apply("bob", ttl("o2", "B1", 0), ttl("o3", "B2", 0)));
        cases.add(abc("replay", "chain-replayed-then-extended")
                .apply("alice", upd("o1", p("b", "one"), 2))
                .apply("alice", upd("o1", p("b", "one"), 2), upd("o2", p("b", "two"), 2)));
        cases.add(abc("replay", "chain-broken-by-other")
                .apply("alice", upd("o1", p("b", "one"), 2))
                .apply("bob", upd("o9", p("b", "bob"), 4))
                .apply("alice", upd("o1", p("b", "one"), 2), upd("o2", p("b", "two"), 2)));
        cases.add(abc("replay", "renamed-insert-replayed-then-referenced")
                .apply("alice", ins("o1", p("a", "dup"), "c"))
                .apply("alice", ins("o1", p("a", "dup"), "c"), upd("o2", p("a", "dup edited"), 0),
                        mov("o3", "a", ""), chk("o4", "a", true)));
        cases.add(abc("replay", "other-author-same-op-id")
                .apply("alice", upd("o1", p("a", "alice"), 1))
                .apply("bob", upd("o1", p("a", "bob"), 1)));
        cases.add(abc("replay", "replay-after-copy-deleted")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob 1"), 2))
                .apply("alice", del("o3", "g1", 5))
                .apply("bob", upd("o2", p("b", "bob 1"), 2), upd("o4", p("b", "bob 2"), 2)));
        cases.add(abc("replay", "remembered-from-store")
                .applyRemembering("alice", remembered("r1", "b", 2, 2, NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, ""),
                        upd("r1", p("b", "ignored"), 2), upd("o2", p("b", "beta next"), 2)));
        cases.add(abc("replay", "remembered-copy-without-base-fails")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .applyRemembering("carol", remembered("r1", "b", null, 5,
                        NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED, "g1"), upd("r1", p("b", "x"), 2)));
        cases.add(abc("replay", "remembered-copy-missing")
                .applyRemembering("bob", remembered("r1", "b", 2, 5,
                        NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED, "gone"), upd("r1", p("b", "x"), 2),
                        upd("o2", p("b", "y"), 2)));
        cases.add(abc("replay", "remembered-rename")
                .applyRemembering("alice", remembered("r1", "a", null, 1,
                        NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RENAMED, "c"), ins("r1", p("a", "x"), ""),
                        upd("o2", p("a", "renamed edit"), 3)));
        cases.add(abc("replay", "remembered-delete-ignored")
                .applyRemembering("alice", remembered("r1", "b", null, null,
                        NoteConflictKind.NOTE_CONFLICT_KIND_DELETE_IGNORED, ""), del("r1", "b", 2)));
        cases.add(abc("replay", "remembered-title")
                .applyRemembering("alice", remembered("r1", "", 0, 0,
                        NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, ""), ttl("r1", "x", 0), ttl("o2", "y", 5)));
        cases.add(abc("replay", "remembered-not-set-op")
                .applyRemembering("alice", remembered("r1", "", null, null,
                        NoteConflictKind.NOTE_CONFLICT_KIND_UNSPECIFIED, ""),
                        NoteOp.newBuilder().setOpId("r1").build(), upd("o2", p("a", "after"), 1)));
    }

    private static void checks(List<Case> cases) {
        Case base = c("check", "only-checks")
                .blocks(todo("t", "milk", false, 1), todo("u", "bread", true, 2));
        cases.add(base.apply("alice", chk("o1", "t", true), chk("o2", "u", false), chk("o3", "zz", true)));
        cases.add(c("check", "concurrent-last-wins")
                .blocks(todo("t", "milk", false, 1))
                .apply("alice", chk("o1", "t", true))
                .apply("bob", chk("o2", "t", false))
                .apply("carol", chk("o3", "t", true)));
        cases.add(c("check", "check-does-not-change-revision")
                .blocks(todo("t", "milk", false, 1))
                .apply("alice", chk("o1", "t", true))
                .apply("bob", upd("o2", todo("t", "oat milk", false, 0), 1)));
        cases.add(c("check", "check-paragraph")
                .blocks(p("a", "alpha", 1))
                .apply("alice", chk("o1", "a", true), chk("o2", "a", true)));
        cases.add(c("check", "check-after-rename")
                .blocks(todo("t", "milk", false, 1))
                .apply("alice", ins("o1", todo("t", "milk 2", false, 0), "t"), chk("o2", "t", true)));
    }

    private static void empties(List<Case> cases) {
        cases.add(c("empty", "no-ops").title("", 0).apply("alice"));
        cases.add(c("empty", "ops-on-empty-document").title("", 0)
                .apply("alice", upd("o1", p("a", "x"), 0), del("o2", "a", 99), mov("o3", "a", ""), chk("o4", "a", true)));
        cases.add(c("empty", "insert-into-empty").title("", 0)
                .apply("alice", ins("o1", p("a", "first"), "zz"), ins("o2", p("b", "second"), "")));
        cases.add(c("empty", "empty-text-blocks")
                .apply("alice", ins("o1", p("a", ""), ""), upd("o2", p("a", ""), 0), ins("o3", p("", ""), "a")));
        cases.add(c("empty", "empty-title-set").title("Something", 2)
                .apply("alice", ttl("o1", "", 2)));
        cases.add(c("empty", "op-not-set-fails")
                .blocks(p("a", "alpha", 1))
                .apply("alice", upd("o1", p("a", "applied before error"), 1), NoteOp.newBuilder().setOpId("o2").build(),
                        upd("o3", p("a", "never"), 2)));
        cases.add(c("empty", "empty-op-id")
                .blocks(p("a", "alpha", 1))
                .apply("alice", upd("", p("a", "first"), 1), upd("", p("a", "second"), 1)));
        cases.add(c("empty", "replace-with-nothing")
                .blocks(p("a", "alpha", 1), p("b", "beta", 2))
                .replace("", false));
        cases.add(c("empty", "identified-empty").identified());
        cases.add(c("empty", "empty-block-id-in-document")
                .blocks(p("", "no id", 1), p("a", "alpha", 2))
                .apply("alice", upd("o1", p("", "edited"), 1), ttl("o2", "T", 0), mov("o3", "a", "")));
    }

    private static void replaces(List<Case> cases) {
        cases.add(abc("replace", "same-content-keeps-revisions")
                .replace("Note", false, p("a", "alpha"), p("b", "beta"), p("c", "gamma")));
        cases.add(abc("replace", "reorder-edit-drop-add")
                .replace("Renamed", false, p("c", "gamma"), p("a", "alpha!"), p("", "added"), p("d", "dee")));
        cases.add(abc("replace", "duplicate-ids-renamed")
                .replace("Note", false, p("a", "alpha"), p("a", "alpha"), p("b", "beta"), p("", "x"), p("", "y")));
        cases.add(c("replace", "marks-inherited-when-not-kept")
                .blocks(marked(p("a", "alpha", 1), bold(0, 2)).toBuilder().setTaskId("task-a").build(),
                        marked(p("b", "beta", 2), bold(0, 2)))
                .replace("Note", false, p("a", "alpha"), p("b", "beta!"), marked(p("c", "gamma"), bold(0, 9))));
        cases.add(c("replace", "keep-incoming-marks")
                .blocks(marked(p("a", "alpha", 1), bold(0, 2)), p("b", "beta", 2))
                .replace("Note", true, p("a", "alpha"),
                        p("b", "beta").toBuilder().setConflictOfBlockId("a").setConflictAuthorUserId("u")
                                .setTaskId("t-b").build(),
                        p("n", "new").toBuilder().setConflictOfBlockId("b").setConflictAuthorUserId("u2")
                                .setConflictOfTitle(true).setTaskId("t-n").build()));
        cases.add(c("replace", "drop-incoming-marks-when-not-kept")
                .blocks(p("a", "alpha", 1))
                .replace("Note", false, p("n", "new").toBuilder().setConflictOfBlockId("a")
                        .setConflictAuthorUserId("u").setTaskId("t-n").build()));
        cases.add(abc("replace", "conflict-marks-kept-on-same-text")
                .apply("alice", upd("o1", p("b", "alice"), 2))
                .apply("bob", upd("o2", p("b", "bob"), 2))
                .replace("Note", false, p("a", "alpha"), p("b", "alice"), p("g1", "bob"), p("c", "gamma"))
                .replace("Note", false, p("a", "alpha"), p("b", "alice"), p("g1", "bob edited"), p("c", "gamma")));
        cases.add(abc("replace", "restores-tombstoned-and-tombstones-dropped")
                .apply("alice", del("o1", "b", 2))
                .replace("Note", false, p("a", "alpha"), p("b", "beta back"))
                .apply("bob", upd("o2", p("c", "gamma back"), 3)));
        cases.add(abc("replace", "then-merge-stale")
                .replace("New title", false, p("a", "alpha 2"), p("b", "beta"), p("c", "gamma"))
                .apply("bob", upd("o1", p("a", "bob alpha"), 1), ttl("o2", "Bob title", 0)));
        cases.add(abc("replace", "new-ids-skip-taken")
                .tomb("g1", "a")
                .replace("Note", false, p("", "x"), p("g2", "taken by incoming"), p("", "y")));
        cases.add(c("identified", "fills-and-dedups")
                .identified(p("", "a"), p("x", "b"), p("x", "c"), p("g1", "d"), p("", "e"), p("g2", "f")));
        cases.add(abc("link", "sets-task").link("b", "task-1").link("b", ""));
        cases.add(abc("link", "missing-block-fails").link("zz", "task-1"));
    }

    private static void misc(List<Case> cases) {
        cases.add(abc("mixed", "batch-of-everything")
                .apply("alice", ttl("o1", "Plan", 0), ins("o2", todo("t", "call", false, 0), "a"), chk("o3", "t", true),
                        mov("o4", "c", ""), upd("o5", p("b", "beta two"), 2), del("o6", "a", 1),
                        ins("o7", p("n", "end"), "zz"))
                .apply("bob", upd("o8", p("a", "alpha by bob"), 1), upd("o9", p("b", "beta by bob"), 2),
                        ttl("o10", "Bob plan", 0), mov("o11", "t", "b")));
        cases.add(abc("mixed", "sequence-wraps")
                .sequence(Integer.MAX_VALUE - 1)
                .apply("alice", upd("o1", p("a", "1"), 1), upd("o2", p("b", "2"), 2), upd("o3", p("c", "3"), 3)));
        cases.add(abc("mixed", "offline-replay-in-order")
                .apply("alice", upd("o1", p("a", "online"), 1))
                .apply("bob", upd("o2", p("a", "offline 1"), 1), ins("o3", p("n", "offline new"), "a"),
                        upd("o4", p("a", "offline 2"), 1), del("o5", "c", 3), mov("o6", "n", "")));
    }

    private static final String[] WORDS = {"milk", "хліб", "яйця", "😀", "🇺🇦",
        "tea", "Ґудзик", "𝄞", "é", "", "list", "Привіт світ", "a👍b"};

    private static Case randomCase(int index) {
        Random random = new Random(RANDOM_SEED + index);
        Case out = c("random", String.format("%04d", index));
        int count = random.nextInt(6);
        int revision = 0;
        for (int i = 0; i < count; i++) {
            revision += 1 + random.nextInt(3);
            out.blocks(randomBlock(random, "s" + i, revision));
        }
        if (random.nextInt(3) == 0) {
            out.tomb("d0", count == 0 || random.nextBoolean() ? "" : "s" + random.nextInt(count));
            if (random.nextBoolean()) {
                out.tomb("d1", "d0");
            }
        }
        out.title(random.nextBoolean() ? "Note" : "Нотатка", random.nextInt(3));
        int rounds = 2 + random.nextInt(6);
        out.generator = run -> {
            List<String> authors = List.of("alice", "bob", "carol");
            Map<String, NoteDocument> views = new HashMap<>();
            authors.forEach(author -> views.put(author, run.snapshot()));
            List<Apply> sent = new ArrayList<>();
            int[] tokens = {0};
            for (int round = 0; round < rounds; round++) {
                String author = authors.get(random.nextInt(authors.size()));
                if (random.nextInt(3) == 0) {
                    views.put(author, run.snapshot());
                }
                int roll = random.nextInt(20);
                if (roll == 0 && !sent.isEmpty()) {
                    Apply again = sent.get(random.nextInt(sent.size()));
                    run.run(new Apply(again.author(), again.ops(), Map.of()));
                    continue;
                }
                if (roll == 1) {
                    List<Block> next = new ArrayList<>();
                    for (Block block : run.document.blocks()) {
                        if (random.nextInt(4) != 0) {
                            next.add(random.nextBoolean() ? block
                                    : block.toBuilder().setText(word(random) + " " + (++tokens[0])).build());
                        }
                    }
                    if (random.nextBoolean()) {
                        next.add(random.nextInt(next.size() + 1), randomBlock(random, "", 0));
                    }
                    run.run(new Replace(random.nextBoolean() ? run.document.title() : "R" + (++tokens[0]), next,
                            random.nextBoolean()));
                    continue;
                }
                Apply apply = new Apply(author, randomOps(random, views.get(author), tokens), Map.of());
                run.run(apply);
                sent.add(apply);
            }
        };
        return out;
    }

    private static String word(Random random) {
        return WORDS[random.nextInt(WORDS.length)];
    }

    private static Block randomBlock(Random random, String id, int revision) {
        BlockType type = BlockType.forNumber(random.nextInt(10));
        String text = word(random) + " " + word(random);
        Block.Builder block = typed(id, type, text).setRevision(revision)
                .setChecked(type == BlockType.BLOCK_TYPE_TODO && random.nextBoolean())
                .setLevel(type == BlockType.BLOCK_TYPE_HEADING ? 1 + random.nextInt(3) : 0)
                .setImageUrl(type == BlockType.BLOCK_TYPE_IMAGE ? "https://img/" + random.nextInt(3) : "")
                .setLanguage(type == BlockType.BLOCK_TYPE_CODE ? "go" : "");
        if (random.nextInt(3) == 0) {
            Formatting.Builder formatting = Formatting.newBuilder();
            int marks = random.nextInt(4);
            for (int i = 0; i < marks; i++) {
                int start = random.nextInt(text.length() + 3) - 1;
                int end = start + random.nextInt(6) - 1;
                int markType = random.nextInt(7);
                String url = markType == MarkType.MARK_TYPE_LINK_VALUE || random.nextInt(4) == 0
                        ? List.of("https://a", "ftp://b", "mailto:c@d", "https://a b", "tel:1").get(random.nextInt(5))
                        : "";
                formatting.addMarks(mark(markType, start, end, url));
            }
            block.setFormatting(formatting);
        }
        return block.build();
    }

    private static List<NoteOp> randomOps(Random random, NoteDocument view, int[] tokens) {
        List<NoteOp> ops = new ArrayList<>();
        List<Block> known = view.blocks();
        int size = 1 + random.nextInt(5);
        for (int i = 0; i < size; i++) {
            String opId = "op" + (++tokens[0]);
            Block target = known.isEmpty() ? null : known.get(random.nextInt(known.size()));
            int kind = target == null ? (random.nextBoolean() ? 0 : 5) : random.nextInt(9);
            String anchor = switch (random.nextInt(5)) {
                case 0 -> "";
                case 1 -> "zz";
                case 2 -> "d0";
                default -> target == null ? "" : known.get(random.nextInt(known.size())).getId();
            };
            int stale = random.nextInt(4) == 0 ? random.nextInt(4) : -1;
            switch (kind) {
                case 0 -> {
                    String id = switch (random.nextInt(4)) {
                        case 0 -> "";
                        case 1 -> target == null ? "" : target.getId();
                        default -> "n" + tokens[0];
                    };
                    Block block = randomBlock(random, id, random.nextInt(5));
                    ops.add(ins(opId, random.nextInt(4) == 0 && target != null
                            ? target.toBuilder().build() : block, anchor));
                }
                case 1, 2 -> {
                    Block next = random.nextInt(4) == 0
                            ? target.toBuilder().clearFormatting().build()
                            : randomBlock(random, target.getId(), 0).toBuilder()
                            .setText(random.nextInt(5) == 0 ? target.getText() : word(random) + " " + tokens[0])
                            .build();
                    ops.add(upd(opId, next, stale >= 0 ? stale : target.getRevision()));
                }
                case 3 -> ops.add(del(opId, target.getId(), stale >= 0 ? stale : target.getRevision()));
                case 4 -> ops.add(mov(opId, target.getId(), anchor));
                case 5 -> ops.add(ttl(opId, random.nextInt(4) == 0 ? view.title() : word(random) + " " + tokens[0],
                        stale >= 0 ? stale : view.titleRevision()));
                case 6 -> ops.add(chk(opId, random.nextInt(6) == 0 ? "zz" : target.getId(), random.nextBoolean()));
                case 7 -> ops.add(upd(opId, randomBlock(random, random.nextBoolean() ? "d0" : "n" + random.nextInt(9), 0),
                        random.nextInt(3)));
                default -> {
                    if (!ops.isEmpty() && random.nextBoolean()) {
                        ops.add(ops.get(random.nextInt(ops.size())));
                    } else {
                        ops.add(upd(opId, randomBlock(random, target.getId(), 0),
                                stale >= 0 ? stale : target.getRevision()));
                    }
                }
            }
        }
        return ops;
    }

    private static List<Case> allCases() {
        List<Case> cases = new ArrayList<>(handCases());
        for (int i = 0; i < RANDOM_CASES; i++) {
            cases.add(randomCase(i));
        }
        return cases;
    }

    @Test
    void goldenFixturesMatchTheJavaMerge() throws IOException {
        boolean record = "1".equals(System.getenv("MERGE_GOLDENS_RECORD"));
        Map<String, String> fixtures = new TreeMap<>();
        for (Case fixture : allCases()) {
            String previous = fixtures.put(fixture.fileName(), fixture.record());
            assertThat(previous).as("duplicate fixture %s", fixture.fileName()).isNull();
        }
        if (record) {
            Files.createDirectories(TESTDATA);
            try (Stream<Path> stale = Files.list(TESTDATA)) {
                for (Path path : stale.filter(path -> path.toString().endsWith(".json")).toList()) {
                    Files.delete(path);
                }
            }
            for (Map.Entry<String, String> entry : fixtures.entrySet()) {
                Files.writeString(TESTDATA.resolve(entry.getKey()), entry.getValue(), StandardCharsets.UTF_8);
            }
            return;
        }
        TreeSet<String> present = new TreeSet<>();
        try (Stream<Path> files = Files.list(TESTDATA)) {
            files.map(path -> path.getFileName().toString()).filter(name -> name.endsWith(".json"))
                    .forEach(present::add);
        }
        assertThat(present).as("fixtures on disk; re-record with MERGE_GOLDENS_RECORD=1")
                .containsExactlyElementsOf(fixtures.keySet());
        for (Map.Entry<String, String> entry : fixtures.entrySet()) {
            assertThat(Files.readString(TESTDATA.resolve(entry.getKey()), StandardCharsets.UTF_8))
                    .as("fixture %s", entry.getKey()).isEqualTo(entry.getValue());
        }
    }
}
