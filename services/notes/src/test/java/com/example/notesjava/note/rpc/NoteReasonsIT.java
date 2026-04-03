package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectException;
import com.example.notesjava.common.error.ErrorReasons;
import com.example.notesjava.support.RpcIntegrationTest;
import com.google.protobuf.Message;
import com.nnc.familymanager.notes.v1.AddCommentRequest;
import com.nnc.familymanager.notes.v1.CreateNotebookRequest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

class NoteReasonsIT extends RpcIntegrationTest {

    private ConnectException failure(String method, Message.Builder request) {
        ConnectException thrown = catchThrowableOfType(ConnectException.class, () -> call(method, request));
        assertThat(thrown).as(method).isNotNull();
        return thrown;
    }

    @Test
    void aHiddenNoteAndAMissingNoteGiveTheSameReason() {
        String noteId = createNote("private").getId();
        actAs(THIRD);

        ConnectException hidden = failure("GetNote", GetNoteRequest.newBuilder().setNoteId(noteId));
        ConnectException missing = failure("GetNote", GetNoteRequest.newBuilder().setNoteId("999999999"));

        assertThat(hidden.reason()).isEqualTo(ErrorReasons.NOTE_NOT_FOUND).isEqualTo(missing.reason());
        assertThat(hidden.params()).isEmpty();
        assertThat(hidden.getMessage()).isEqualTo(missing.getMessage());
    }

    @Test
    void inputTheUserCanFixNamesItsReason() {
        assertThat(failure("CreateNotebook", CreateNotebookRequest.newBuilder().setName(" ")).reason())
                .isEqualTo(ErrorReasons.NAME_REQUIRED);

        ConnectException tooLong = failure("AddComment", AddCommentRequest.newBuilder()
                .setNoteId(createNote("commented").getId())
                .setBody("x".repeat(100_001)));
        assertThat(tooLong.reason()).isEqualTo(ErrorReasons.TEXT_TOO_LONG);
        assertThat(tooLong.params()).containsEntry("field", "body").containsKey("max");
    }

    @Test
    void aViewerIsToldTheNoteIsViewOnlyOrOwnerOnly() {
        String noteId = createNote("shared").getId();
        share(noteId, OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        actAs(OTHER);

        assertThat(failure("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(noteId)).reason())
                .isEqualTo(ErrorReasons.OWNER_REQUIRED);
    }
}
