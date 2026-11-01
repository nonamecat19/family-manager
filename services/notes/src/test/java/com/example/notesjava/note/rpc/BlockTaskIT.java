package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.ApplyNoteOpsRequest;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.DeleteBlockOp;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.InsertBlockOp;
import com.nnc.familymanager.notes.v1.LinkBlockTaskRequest;
import com.nnc.familymanager.notes.v1.LinkBlockTaskResponse;
import com.nnc.familymanager.notes.v1.ListNoteVersionsRequest;
import com.nnc.familymanager.notes.v1.ListNoteVersionsResponse;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.NoteOp;
import com.nnc.familymanager.notes.v1.RestoreNoteVersionRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.UpdateBlockOp;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class BlockTaskIT extends RpcIntegrationTest {

    private static final String TASK = "aaaaaaaa-0000-4000-8000-000000000001";
    private static final String NEXT = "aaaaaaaa-0000-4000-8000-000000000002";

    private static Block todo(String text) {
        return Block.newBuilder().setId("t1").setType(BlockType.BLOCK_TYPE_TODO).setText(text).build();
    }

    private static LinkBlockTaskRequest.Builder link(String noteId, String taskId) {
        return LinkBlockTaskRequest.newBuilder().setNoteId(noteId).setBlockId("t1").setTaskId(taskId);
    }

    private static ApplyNoteOpsRequest.Builder ops(String noteId, NoteOp.Builder op) {
        return ApplyNoteOpsRequest.newBuilder().setNoteId(noteId).addOps(op.setOpId(UUID.randomUUID().toString()));
    }

    private String taskOf(String noteId) {
        return get(noteId).getBlocks(0).getTaskId();
    }

    @Test
    void theFirstLinkStaysUntilItIsReplacedByName() {
        Note note = createNote("shopping", "", todo("milk"));

        LinkBlockTaskResponse first = call("LinkBlockTask", link(note.getId(), TASK));
        assertThat(first.getTaskId()).isEqualTo(TASK);
        assertThat(first.getNote().getBlocks(0).getTaskId()).isEqualTo(TASK);
        assertThat(first.getNote().getBlocks(0).getRevision()).isEqualTo(note.getBlocks(0).getRevision());

        LinkBlockTaskResponse again = call("LinkBlockTask", link(note.getId(), TASK));
        assertThat(again.getNote().getVersion()).isEqualTo(first.getNote().getVersion());

        LinkBlockTaskResponse late = call("LinkBlockTask", link(note.getId(), NEXT));
        assertThat(late.getTaskId()).isEqualTo(TASK);
        assertThat(taskOf(note.getId())).isEqualTo(TASK);

        LinkBlockTaskResponse replaced = call("LinkBlockTask", link(note.getId(), NEXT).setReplacesTaskId(TASK));
        assertThat(replaced.getTaskId()).isEqualTo(NEXT);
        assertThat(taskOf(note.getId())).isEqualTo(NEXT);
    }

    @Test
    void onlyAnEditorMayLinkAChecklistItem() {
        Note note = createNote("private", "", todo("gift"), paragraph("p1", "text"));
        actAs(OTHER);
        refused(ConnectCode.NOT_FOUND, "LinkBlockTask", link(note.getId(), TASK));

        actAs(OWNER);
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        actAs(OTHER);
        refused(ConnectCode.PERMISSION_DENIED, "LinkBlockTask", link(note.getId(), TASK));

        actAs(OWNER);
        refused(ConnectCode.INVALID_ARGUMENT, "LinkBlockTask", link(note.getId(), "not-a-task"));
        refused(ConnectCode.NOT_FOUND, "LinkBlockTask", link(note.getId(), TASK).setBlockId("gone"));
        refused(ConnectCode.INVALID_ARGUMENT, "LinkBlockTask", link(note.getId(), TASK).setBlockId("p1"));
        assertThat(taskOf(note.getId())).isEmpty();

        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        refused(ConnectCode.NOT_FOUND, "LinkBlockTask", link(note.getId(), TASK));
    }

    @Test
    void editsKeepTheLinkAndCannotForgeOne() {
        Note note = createNote("shopping", "", todo("milk").toBuilder().setTaskId(TASK).build());
        assertThat(taskOf(note.getId())).isEmpty();

        call("LinkBlockTask", link(note.getId(), TASK));
        call("ApplyNoteOps", ops(note.getId(), NoteOp.newBuilder().setUpdateBlock(UpdateBlockOp.newBuilder()
                .setBlock(todo("oat milk").toBuilder().setTaskId(NEXT))
                .setBaseRevision(note.getBlocks(0).getRevision()))));
        assertThat(get(note.getId()).getBlocks(0).getText()).isEqualTo("oat milk");
        assertThat(taskOf(note.getId())).isEqualTo(TASK);

        call("UpdateNote", UpdateNoteRequest.newBuilder()
                .setNoteId(note.getId())
                .setExpectedVersion(get(note.getId()).getVersion())
                .addBlocks(todo("soy milk")));
        assertThat(taskOf(note.getId())).isEqualTo(TASK);

        call("ApplyNoteOps", ops(note.getId(), NoteOp.newBuilder().setInsertBlock(InsertBlockOp.newBuilder()
                .setBlock(todo("forged").toBuilder().setId("t2").setTaskId(NEXT))
                .setAfterBlockId("t1"))));
        assertThat(get(note.getId()).getBlocks(1).getTaskId()).isEmpty();
    }

    @Test
    void restoringAVersionBringsBackTheLinkOfADeletedItem() {
        Note note = createNote("shopping", "", todo("milk"), paragraph("p1", "text"));
        call("LinkBlockTask", link(note.getId(), TASK));
        call("ApplyNoteOps", ops(note.getId(), NoteOp.newBuilder().setDeleteBlock(DeleteBlockOp.newBuilder()
                .setBlockId("t1").setBaseRevision(note.getBlocks(0).getRevision()))));
        assertThat(get(note.getId()).getBlocksList()).extracting(Block::getId).containsExactly("p1");

        ListNoteVersionsResponse history = call("ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(note.getId()));
        call("RestoreNoteVersion", RestoreNoteVersionRequest.newBuilder()
                .setNoteId(note.getId()).setVersionId(history.getVersions(0).getId()));

        assertThat(taskOf(note.getId())).isEqualTo(TASK);
    }
}
