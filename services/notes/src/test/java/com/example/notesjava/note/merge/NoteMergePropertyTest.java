package com.example.notesjava.note.merge;

import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.DeleteBlockOp;
import com.nnc.familymanager.notes.v1.InsertBlockOp;
import com.nnc.familymanager.notes.v1.MoveBlockOp;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.SetCheckedOp;
import com.nnc.familymanager.notes.v1.SetTitleOp;
import com.nnc.familymanager.notes.v1.UpdateBlockOp;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;

class NoteMergePropertyTest {

    private static final int SEEDS = 3000;
    private static final int AUTHORS = 3;

    private record Batch(int author, List<NoteOp> ops) {
    }

    private static final class World {

        private final Random random;
        private int tokens;
        private int generated;
        private final Supplier<String> ids = () -> "g" + (++generated);
        private final NoteDocument document;
        private final List<Map<String, NoteMerge.Applied>> remembered = new ArrayList<>();

        private World(long seed) {
            random = new Random(seed);
            List<Block> blocks = new ArrayList<>();
            for (int i = 0; i < 1 + random.nextInt(4); i++) {
                blocks.add(block("start" + i, token()));
            }
            document = new NoteDocument("title", 0, 0, blocks, Map.of());
            for (int i = 0; i < AUTHORS; i++) {
                remembered.add(new HashMap<>());
            }
        }

        private String token() {
            return "t" + (++tokens);
        }

        private NoteDocument snapshot() {
            return new NoteDocument(document.title(), document.titleRevision(), document.sequence(),
                    document.blocks(), document.tombstones());
        }

        private Batch batch(int author, NoteDocument view) {
            List<NoteOp> ops = new ArrayList<>();
            List<Block> known = view.blocks();
            Set<String> written = new HashSet<>();
            int size = 1 + random.nextInt(4);
            for (int i = 0; i < size; i++) {
                NoteOp.Builder op = NoteOp.newBuilder().setOpId("op" + (++tokens));
                Block target = known.isEmpty() ? null : known.get(random.nextInt(known.size()));
                String anchor = target == null || random.nextBoolean() ? "" : target.getId();
                int kind = target == null ? 0 : random.nextInt(6);
                if (kind == 1 && !written.add(target.getId())) {
                    kind = 4;
                }
                if (kind == 5 && !written.add("title")) {
                    kind = 4;
                }
                switch (kind) {
                    case 0 -> op.setInsertBlock(InsertBlockOp.newBuilder()
                            .setBlock(block("new" + (++tokens), token()))
                            .setAfterBlockId(anchor));
                    case 1 -> op.setUpdateBlock(UpdateBlockOp.newBuilder()
                            .setBlock(block(target.getId(), token()))
                            .setBaseRevision(target.getRevision()));
                    case 2 -> op.setDeleteBlock(DeleteBlockOp.newBuilder()
                            .setBlockId(target.getId())
                            .setBaseRevision(target.getRevision()));
                    case 3 -> op.setMoveBlock(MoveBlockOp.newBuilder()
                            .setBlockId(target.getId())
                            .setAfterBlockId(known.get(random.nextInt(known.size())).getId()));
                    case 4 -> op.setSetChecked(SetCheckedOp.newBuilder()
                            .setBlockId(target.getId())
                            .setChecked(random.nextBoolean()));
                    default -> op.setSetTitle(SetTitleOp.newBuilder()
                            .setTitle(token())
                            .setBaseRevision(view.titleRevision()));
                }
                ops.add(op.build());
            }
            return new Batch(author, ops);
        }

        private NoteOp rewrite(NoteDocument view, String blockId) {
            NoteOp.Builder op = NoteOp.newBuilder().setOpId("op" + (++tokens));
            if (blockId.isEmpty()) {
                return op.setSetTitle(SetTitleOp.newBuilder()
                        .setTitle(token())
                        .setBaseRevision(view.titleRevision())).build();
            }
            return op.setUpdateBlock(UpdateBlockOp.newBuilder()
                    .setBlock(block(blockId, token()))
                    .setBaseRevision(view.block(view.indexOf(blockId)).getRevision())).build();
        }

        private NoteMerge merge(int author) {
            return new NoteMerge(document, "author" + author, ids, new HashMap<>(remembered.get(author)));
        }

        private void apply(Batch batch) {
            NoteMerge merge = merge(batch.author());
            batch.ops().forEach(merge::apply);
            remembered.get(batch.author()).putAll(merge.fresh());
        }
    }

    private static Block block(String id, String text) {
        return Block.newBuilder().setId(id).setType(BlockType.BLOCK_TYPE_PARAGRAPH).setText(text).build();
    }

    private static Set<String> texts(NoteDocument document) {
        Set<String> texts = new HashSet<>();
        texts.add(document.title());
        document.blocks().forEach(block -> texts.add(block.getText()));
        return texts;
    }

    private static String written(NoteOp op) {
        return switch (op.getOpCase()) {
            case INSERT_BLOCK -> op.getInsertBlock().getBlock().getText();
            case UPDATE_BLOCK -> op.getUpdateBlock().getBlock().getText();
            case SET_TITLE -> op.getSetTitle().getTitle();
            default -> null;
        };
    }

    private static void assertUniqueIds(NoteDocument document) {
        assertThat(document.blocks()).extracting(Block::getId).doesNotHaveDuplicates();
    }

    @Test
    void textDisappearsOnlyWhenItsReplacementWasMadeAfterSeeingIt() {
        for (long seed = 0; seed < SEEDS; seed++) {
            World world = new World(seed);
            List<NoteDocument> views = new ArrayList<>();
            for (int i = 0; i < AUTHORS; i++) {
                views.add(world.snapshot());
            }
            for (int round = 0; round < 12; round++) {
                int author = world.random.nextInt(AUTHORS);
                if (world.random.nextInt(3) == 0) {
                    views.set(author, world.snapshot());
                }
                Batch batch = world.batch(author, views.get(author));
                NoteMerge merge = world.merge(author);
                Set<String> own = new HashSet<>();
                for (NoteOp op : batch.ops()) {
                    Set<String> before = texts(world.document);
                    Set<String> allowed = replaceable(world.document, op, own);

                    merge.apply(op);

                    Set<String> lost = new HashSet<>(before);
                    lost.removeAll(texts(world.document));
                    assertThat(allowed).as("seed %d lost %s by %s", seed, lost, op).containsAll(lost);
                    if (written(op) != null) {
                        assertThat(texts(world.document)).as("seed %d %s", seed, op).contains(written(op));
                        own.add(written(op));
                    }
                    assertUniqueIds(world.document);
                }
                world.remembered.get(author).putAll(merge.fresh());
            }
        }
    }

    private static Set<String> replaceable(NoteDocument document, NoteOp op, Set<String> own) {
        String text = null;
        int base = 0;
        int revision = -1;
        switch (op.getOpCase()) {
            case UPDATE_BLOCK, DELETE_BLOCK -> {
                boolean update = op.getOpCase() == NoteOp.OpCase.UPDATE_BLOCK;
                String id = update ? op.getUpdateBlock().getBlock().getId() : op.getDeleteBlock().getBlockId();
                base = update ? op.getUpdateBlock().getBaseRevision() : op.getDeleteBlock().getBaseRevision();
                int index = document.indexOf(id);
                if (index >= 0) {
                    text = document.block(index).getText();
                    revision = document.block(index).getRevision();
                }
            }
            case SET_TITLE -> {
                text = document.title();
                base = op.getSetTitle().getBaseRevision();
                revision = document.titleRevision();
            }
            default -> {
            }
        }
        return text != null && (base == revision || own.contains(text)) ? Set.of(text) : Set.of();
    }

    @Test
    void replayingAnyEarlierBatchChangesNothing() {
        for (long seed = 0; seed < SEEDS; seed++) {
            World world = new World(seed);
            List<Batch> sent = new ArrayList<>();
            NoteDocument stale = world.snapshot();
            for (int round = 0; round < 10; round++) {
                if (world.random.nextInt(3) == 0) {
                    stale = world.snapshot();
                }
                Batch batch = world.batch(world.random.nextInt(AUTHORS),
                        world.random.nextBoolean() ? stale : world.snapshot());
                world.apply(batch);
                sent.add(batch);

                Batch again = sent.get(world.random.nextInt(sent.size()));
                NoteDocument before = world.snapshot();
                world.apply(again);

                assertThat(world.document.blocks()).as("seed %d", seed).isEqualTo(before.blocks());
                assertThat(world.document.title()).isEqualTo(before.title());
                assertThat(world.document.sequence()).isEqualTo(before.sequence());
            }
        }
    }

    @Test
    void concurrentEditsKeepEveryWrittenTextInAnyArrivalOrder() {
        for (long seed = 0; seed < SEEDS; seed++) {
            World world = new World(seed);
            NoteDocument base = world.snapshot();
            List<Batch> batches = new ArrayList<>();
            for (int author = 0; author < AUTHORS; author++) {
                batches.add(world.batch(author, base));
            }
            List<Batch> arrivals = new ArrayList<>();
            if (world.random.nextBoolean()) {
                arrivals.addAll(batches);
            } else {
                batches.forEach(batch -> batch.ops()
                        .forEach(op -> arrivals.add(new Batch(batch.author(), List.of(op)))));
            }
            Collections.shuffle(arrivals, world.random);

            arrivals.forEach(world::apply);
            arrivals.forEach(world::apply);

            for (Batch batch : batches) {
                for (int i = 0; i < batch.ops().size(); i++) {
                    NoteOp op = batch.ops().get(i);
                    if (written(op) != null && !deletedLater(batch, i)) {
                        assertThat(texts(world.document)).as("seed %d %s", seed, op).contains(written(op));
                    }
                }
            }
            assertUniqueIds(world.document);
        }
    }

    private static boolean deletedLater(Batch batch, int write) {
        NoteOp op = batch.ops().get(write);
        return op.hasUpdateBlock() && batch.ops().subList(write + 1, batch.ops().size()).stream()
                .anyMatch(later -> later.hasDeleteBlock()
                        && later.getDeleteBlock().getBlockId().equals(op.getUpdateBlock().getBlock().getId()));
    }

    @Test
    void severalUpdatesOfOneBlockInABatchNeverMakeMoreThanOneCopy() {
        for (long seed = 0; seed < SEEDS; seed++) {
            World world = new World(seed);
            NoteDocument base = world.snapshot();
            List<Batch> batches = new ArrayList<>();
            List<Map<String, NoteOp>> latest = new ArrayList<>();
            for (int author = 0; author < AUTHORS; author++) {
                List<NoteOp> ops = new ArrayList<>();
                Map<String, NoteOp> finals = new HashMap<>();
                int size = 2 + world.random.nextInt(5);
                for (int i = 0; i < size; i++) {
                    int target = world.random.nextInt(base.blocks().size() + 1);
                    String key = target == base.blocks().size() ? "" : base.blocks().get(target).getId();
                    NoteOp op = world.rewrite(base, key);
                    ops.add(op);
                    finals.put(key, op);
                }
                batches.add(new Batch(author, ops));
                latest.add(finals);
            }
            int expected = base.blocks().size();
            Set<String> keys = new HashSet<>();
            latest.forEach(finals -> keys.addAll(finals.keySet()));
            for (String key : keys) {
                expected += (int) latest.stream().filter(finals -> finals.containsKey(key)).count() - 1;
            }
            List<Batch> arrivals = new ArrayList<>(batches);
            Collections.shuffle(arrivals, world.random);

            arrivals.forEach(world::apply);
            arrivals.forEach(world::apply);

            assertThat(world.document.blocks()).as("seed %d", seed).hasSize(expected);
            for (Map<String, NoteOp> finals : latest) {
                for (NoteOp op : finals.values()) {
                    assertThat(texts(world.document)).as("seed %d %s", seed, op).contains(written(op));
                }
            }

            Batch again = batches.get(world.random.nextInt(AUTHORS));
            List<String> rewritten = new ArrayList<>(latest.get(again.author()).keySet());
            NoteOp next = world.rewrite(base, rewritten.get(world.random.nextInt(rewritten.size())));
            List<NoteOp> longer = new ArrayList<>(again.ops());
            longer.add(next);
            world.apply(new Batch(again.author(), longer));

            assertThat(world.document.blocks()).as("seed %d", seed).hasSize(expected);
            assertThat(texts(world.document)).as("seed %d", seed).contains(written(next));
            assertUniqueIds(world.document);
        }
    }

    @Test
    void anEditArrivingBeforeItsInsertKeepsBothTexts() {
        for (long seed = 0; seed < SEEDS; seed++) {
            World world = new World(seed);
            NoteOp insert = NoteOp.newBuilder().setOpId("insert").setInsertBlock(InsertBlockOp.newBuilder()
                    .setBlock(block("fresh", "first"))).build();
            NoteOp update = NoteOp.newBuilder().setOpId("update").setUpdateBlock(UpdateBlockOp.newBuilder()
                    .setBlock(block("fresh", "second"))).build();
            List<Batch> arrivals = new ArrayList<>(List.of(
                    new Batch(0, List.of(insert)),
                    new Batch(0, List.of(update)),
                    world.batch(1, world.snapshot())));
            Collections.shuffle(arrivals, world.random);

            arrivals.forEach(world::apply);

            assertThat(texts(world.document)).as("seed %d", seed).contains("second");
            assertUniqueIds(world.document);
        }
    }
}
