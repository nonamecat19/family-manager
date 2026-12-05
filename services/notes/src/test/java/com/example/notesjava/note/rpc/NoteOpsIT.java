package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.Activity;
import com.nnc.familymanager.notes.v1.ActivityKind;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsRequest;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsResponse;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.DeleteBlockOp;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.InsertBlockOp;
import com.nnc.familymanager.notes.v1.ListActivityRequest;
import com.nnc.familymanager.notes.v1.ListActivityResponse;
import com.nnc.familymanager.notes.v1.ListNoteVersionsRequest;
import com.nnc.familymanager.notes.v1.ListNoteVersionsResponse;
import com.nnc.familymanager.notes.v1.MoveBlockOp;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.NoteConflict;
import com.nnc.familymanager.notes.v1.NoteConflictKind;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.SetCheckedOp;
import com.nnc.familymanager.notes.v1.SetTitleOp;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.UpdateBlockOp;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import com.nnc.familymanager.notes.v1.UpdateNoteResponse;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class NoteOpsIT extends RpcIntegrationTest {

    private static NoteOp.Builder op() {
        return NoteOp.newBuilder().setOpId(UUID.randomUUID().toString());
    }

    private static NoteOp insert(String id, String text, String after) {
        return op().setInsertBlock(InsertBlockOp.newBuilder().setBlock(paragraph(id, text)).setAfterBlockId(after))
                .build();
    }

    private static NoteOp edit(Block base, String text) {
        return op().setUpdateBlock(UpdateBlockOp.newBuilder()
                .setBlock(base.toBuilder().setText(text))
                .setBaseRevision(base.getRevision())).build();
    }

    private static NoteOp remove(Block base) {
        return op().setDeleteBlock(DeleteBlockOp.newBuilder().setBlockId(base.getId())
                .setBaseRevision(base.getRevision())).build();
    }

    private static NoteOp tick(String id, boolean checked) {
        return op().setSetChecked(SetCheckedOp.newBuilder().setBlockId(id).setChecked(checked)).build();
    }

    private ApplyNoteOpsResponse apply(String noteId, NoteOp... ops) {
        return call("ApplyNoteOps", ApplyNoteOpsRequest.newBuilder().setNoteId(noteId).addAllOps(List.of(ops)));
    }

    private static List<String> texts(Note note) {
        return note.getBlocksList().stream().map(Block::getText).toList();
    }

    private Note list(String... lines) {
        return createNote("list", "", IntStream.range(0, lines.length)
                .mapToObj(i -> paragraph("b" + i, lines[i]))
                .toArray(Block[]::new));
    }

    @Test
    void editsOfDifferentBlocksMergeAndATickNeverConflicts() {
        Note note = list("milk", "bread");
        Block milk = note.getBlocks(0);
        Block bread = note.getBlocks(1);

        apply(note.getId(), edit(milk, "oat milk"), tick(bread.getId(), true));
        ApplyNoteOpsResponse second = apply(note.getId(), edit(bread, "rye bread"), tick(milk.getId(), true));

        assertThat(second.getConflictsList()).isEmpty();
        assertThat(texts(second.getNote())).containsExactly("oat milk", "rye bread");
        assertThat(second.getNote().getBlocksList()).allMatch(Block::getChecked);
    }

    @Test
    void twoEditsOfOneBlockKeepBothAndRecordWhoseCopyItIs() {
        Note note = list("dinner at 7", "bring wine");
        Block dinner = note.getBlocks(0);
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_EDIT);

        apply(note.getId(), edit(dinner, "dinner at 8"));
        actAs(OTHER);
        ApplyNoteOpsResponse merged = apply(note.getId(), edit(dinner, "dinner at 6"));

        assertThat(texts(merged.getNote())).containsExactly("dinner at 8", "dinner at 6", "bring wine");
        Block copy = merged.getNote().getBlocks(1);
        assertThat(copy.getConflictOfBlockId()).isEqualTo(dinner.getId());
        assertThat(copy.getConflictAuthorUserId()).isEqualTo(OTHER);
        assertThat(merged.getConflictsList()).singleElement().satisfies(conflict -> {
            assertThat(conflict.getKind()).isEqualTo(NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_COPIED);
            assertThat(conflict.getNewBlockId()).isEqualTo(copy.getId());
        });
        actAs(OWNER);
        ListNoteVersionsResponse history = call("ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(note.getId()));
        assertThat(history.getVersions(0).getPreview()).isEqualTo("dinner at 8 bring wine");

        ApplyNoteOpsResponse resolved = apply(note.getId(), remove(merged.getNote().getBlocks(0)));
        assertThat(resolved.getNote().getBlocks(0).getConflictOfBlockId()).isEmpty();
        assertThat(texts(resolved.getNote())).containsExactly("dinner at 6", "bring wine");
    }

    @Test
    void laterStaleEditsOfABlockFollowTheFirstCopyAlsoWhenResent() {
        Note note = list("dinner at 7");
        Block dinner = note.getBlocks(0);
        apply(note.getId(), edit(dinner, "dinner at 8"));

        NoteOp first = edit(dinner, "dinner at 6");
        NoteOp second = edit(dinner, "dinner at 6:30");
        apply(note.getId(), first, second);
        apply(note.getId(), first, second);
        ApplyNoteOpsResponse merged = apply(note.getId(), first, second, edit(dinner, "dinner at 6:45"));

        assertThat(texts(merged.getNote())).containsExactly("dinner at 8", "dinner at 6:45");
        assertThat(merged.getConflictsList())
                .extracting(NoteConflict::getNewBlockId)
                .containsOnly(merged.getNote().getBlocks(1).getId());
    }

    @Test
    void aChainThatStartsFromAnExistingCopyKeepsUsingIt() {
        Note note = list("dinner at 7");
        Block dinner = note.getBlocks(0);
        apply(note.getId(), edit(dinner, "dinner at 8"));
        apply(note.getId(), edit(dinner, "dinner at 6"));

        ApplyNoteOpsResponse merged = apply(note.getId(),
                edit(dinner, "dinner at 6"), edit(dinner, "dinner at 6:30"));

        assertThat(texts(merged.getNote())).containsExactly("dinner at 8", "dinner at 6:30");
    }

    @Test
    void aStaleTitleIsKeptAsACopyAtTheTop() {
        Note note = list("a");
        NoteOp rename = op().setSetTitle(SetTitleOp.newBuilder().setTitle("first")
                .setBaseRevision(note.getTitleRevision())).build();
        NoteOp competing = op().setSetTitle(SetTitleOp.newBuilder().setTitle("second")
                .setBaseRevision(note.getTitleRevision())).build();

        apply(note.getId(), rename);
        ApplyNoteOpsResponse merged = apply(note.getId(), competing);

        assertThat(merged.getNote().getTitle()).isEqualTo("first");
        assertThat(texts(merged.getNote())).containsExactly("second", "a");
        assertThat(merged.getNote().getBlocks(0).getConflictOfTitle()).isTrue();
    }

    @Test
    void anEditBeatsADeleteInEitherOrder() {
        Note note = list("keep", "target", "tail");
        Block target = note.getBlocks(1);

        apply(note.getId(), edit(target, "edited"));
        ApplyNoteOpsResponse ignored = apply(note.getId(), remove(target));

        assertThat(texts(ignored.getNote())).containsExactly("keep", "edited", "tail");
        assertThat(ignored.getConflictsList()).extracting(NoteConflict::getKind)
                .containsExactly(NoteConflictKind.NOTE_CONFLICT_KIND_DELETE_IGNORED);

        Block current = ignored.getNote().getBlocks(1);
        apply(note.getId(), remove(current));
        ApplyNoteOpsResponse restored = apply(note.getId(), edit(current, "again"));

        assertThat(texts(restored.getNote())).containsExactly("keep", "again", "tail");
        assertThat(restored.getConflictsList()).extracting(NoteConflict::getKind)
                .containsExactly(NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RESTORED);
    }

    @Test
    void anInsertOrMoveAfterAGoneBlockLandsWhereItWas() {
        Note note = list("one", "two", "three");
        apply(note.getId(), remove(note.getBlocks(1)));

        ApplyNoteOpsResponse inserted = apply(note.getId(), insert("x", "after two", "b1"));
        assertThat(texts(inserted.getNote())).containsExactly("one", "after two", "three");

        ApplyNoteOpsResponse moved = apply(note.getId(),
                op().setMoveBlock(MoveBlockOp.newBuilder().setBlockId("b2").setAfterBlockId("b1")).build());
        assertThat(texts(moved.getNote())).containsExactly("one", "three", "after two");

        ApplyNoteOpsResponse unknown = apply(note.getId(), insert("y", "end", "never-existed"));
        assertThat(texts(unknown.getNote())).endsWith("end");
    }

    @Test
    void aReplayedBatchChangesNothingAndReportsTheSameConflicts() {
        Note note = list("base");
        Block base = note.getBlocks(0);
        apply(note.getId(), edit(base, "theirs"));
        NoteOp[] batch = {insert("n", "added", "b0"), edit(base, "mine")};

        ApplyNoteOpsResponse first = apply(note.getId(), batch);
        ApplyNoteOpsResponse again = apply(note.getId(), batch);

        assertThat(again.getNote().getBlocksList()).isEqualTo(first.getNote().getBlocksList());
        assertThat(again.getNote().getVersion()).isEqualTo(first.getNote().getVersion());
        assertThat(again.getConflictsList()).isEqualTo(first.getConflictsList());
    }

    @Test
    void oneBatchMayEditWhatItJustWroteAlsoWhenResentWithMore() {
        Note note = list("a");
        Block a = note.getBlocks(0);
        NoteOp add = insert("n", "draft", "b0");
        NoteOp first = edit(a, "a1");

        apply(note.getId(), add, first);
        ApplyNoteOpsResponse merged = apply(note.getId(), add, first, edit(a, "a2"),
                edit(paragraph("n", "draft"), "final"));

        assertThat(merged.getConflictsList()).isEmpty();
        assertThat(texts(merged.getNote())).containsExactly("a2", "final");
    }

    @Test
    void anInsertWhoseIdIsTakenGetsANewIdThatLaterOpsInTheBatchFollow() {
        Note note = list("taken");

        ApplyNoteOpsResponse merged = apply(note.getId(), insert("b0", "mine", "b0"), tick("b0", true));

        assertThat(texts(merged.getNote())).containsExactly("taken", "mine");
        assertThat(merged.getNote().getBlocks(0).getChecked()).isFalse();
        assertThat(merged.getNote().getBlocks(1).getChecked()).isTrue();
        assertThat(merged.getConflictsList()).singleElement().satisfies(conflict -> {
            assertThat(conflict.getKind()).isEqualTo(NoteConflictKind.NOTE_CONFLICT_KIND_BLOCK_RENAMED);
            assertThat(conflict.getNewBlockId()).isEqualTo(merged.getNote().getBlocks(1).getId());
        });
    }

    @Test
    void concurrentBatchesLoseNothing() throws Exception {
        Note note = list("seed");
        try (var pool = Executors.newFixedThreadPool(8)) {
            for (var future : pool.invokeAll(IntStream.range(0, 24)
                    .<Callable<ApplyNoteOpsResponse>>mapToObj(i ->
                            () -> apply(note.getId(), insert("c" + i, "line " + i, "b0")))
                    .toList())) {
                future.get();
            }
        }

        assertThat(texts(get(note.getId()))).hasSize(25)
                .containsAll(IntStream.range(0, 24).mapToObj(i -> "line " + i).toList());
    }

    @Test
    void aSingleTickIsRecordedAsATick() {
        Note note = createNote("chores", "", paragraph("t", "dishes").toBuilder()
                .setType(BlockType.BLOCK_TYPE_TODO).build());

        apply(note.getId(), tick("t", true));

        ListActivityResponse activity = call("ListActivity",
                ListActivityRequest.newBuilder().setNoteId(note.getId()));
        assertThat(activity.getActivityList()).extracting(Activity::getKind)
                .startsWith(ActivityKind.ACTIVITY_KIND_TASK_CHECKED);
    }

    @Test
    void onlyThoseWhoMayEditMayApplyOperations() {
        Note note = list("mine");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        ApplyNoteOpsRequest.Builder request = ApplyNoteOpsRequest.newBuilder()
                .setNoteId(note.getId()).addOps(insert("z", "intruder", ""));

        actAs(OTHER);
        refused(ConnectCode.PERMISSION_DENIED, "ApplyNoteOps", request);
        actAs(THIRD);
        refused(ConnectCode.NOT_FOUND, "ApplyNoteOps", request);
        actAs(OWNER);
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        refused(ConnectCode.NOT_FOUND, "ApplyNoteOps", request);
    }

    @Test
    void malformedBatchesAreRefusedWhole() {
        Note note = list("a");
        NoteOp good = insert("n", "never", "");

        for (NoteOp bad : List.of(op().build(), NoteOp.newBuilder().setSetChecked(
                        SetCheckedOp.newBuilder().setBlockId("b0")).build(), good,
                op().setSetTitle(SetTitleOp.newBuilder().setTitle(" ")).build())) {
            refused(ConnectCode.INVALID_ARGUMENT, "ApplyNoteOps",
                    ApplyNoteOpsRequest.newBuilder().setNoteId(note.getId()).addOps(good).addOps(bad));
        }

        assertThat(texts(get(note.getId()))).containsExactly("a");
    }

    @Test
    void anOldClientSavingWholeNotesKeepsMarksOnUnchangedTextAndCannotOverwriteBlindly() {
        Note note = list("shared");
        Block shared = note.getBlocks(0);
        apply(note.getId(), edit(shared, "theirs"));
        Note conflicted = apply(note.getId(), edit(shared, "mine")).getNote();
        UpdateNoteRequest.Builder stale = UpdateNoteRequest.newBuilder()
                .setNoteId(note.getId()).setExpectedVersion(note.getVersion()).addBlocks(paragraph("b0", "old"));
        refused(ConnectCode.FAILED_PRECONDITION, "UpdateNote", stale);

        UpdateNoteRequest.Builder save = UpdateNoteRequest.newBuilder()
                .setNoteId(note.getId()).setExpectedVersion(conflicted.getVersion());
        conflicted.getBlocksList().forEach(block -> save.addBlocks(paragraph(block.getId(), block.getText())));
        save.addBlocks(paragraph("", "no id"));
        UpdateNoteResponse saved = call("UpdateNote", save);

        assertThat(saved.getNote().getBlocks(1).getConflictOfBlockId()).isEqualTo("b0");
        assertThat(saved.getNote().getBlocks(0).getRevision()).isEqualTo(conflicted.getBlocks(0).getRevision());
        assertThat(saved.getNote().getBlocks(2).getId()).isNotEmpty();

        ApplyNoteOpsResponse stillStale = apply(note.getId(), edit(shared, "late"));
        assertThat(texts(stillStale.getNote())).contains("theirs", "mine", "late");
    }

    @Test
    void aBlockStoredWithoutAnIdCanStillBeAddressed() {
        Note note = createNote("bot", "", paragraph("", "from telegram"), paragraph("", "second"));
        assertThat(note.getBlocksList()).extracting(Block::getId).doesNotContain("").doesNotHaveDuplicates();

        jdbc.update("UPDATE notes SET blocks = ? WHERE id = ?",
                "[{\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"legacy\"}]", Long.valueOf(note.getId()));
        Block legacy = get(note.getId()).getBlocks(0);

        assertThat(texts(apply(note.getId(), edit(legacy, "changed")).getNote())).containsExactly("changed");
    }
}
