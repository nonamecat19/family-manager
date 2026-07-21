package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ToggleStarRequest;
import com.nnc.familymanager.notes.v1.ToggleStarResponse;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class NoteStarsIT extends RpcIntegrationTest {

    private Note star(String noteId, boolean starred) {
        ToggleStarResponse response = call("ToggleStar",
                ToggleStarRequest.newBuilder().setNoteId(noteId).setStarred(starred));
        return response.getNote();
    }

    private ListNotesRequest.Builder starredOnly() {
        return ListNotesRequest.newBuilder().setStarredOnly(true);
    }

    private boolean legacyColumn(String noteId) {
        return jdbc.queryForObject("SELECT starred FROM notes WHERE id = ?", Boolean.class, Long.valueOf(noteId));
    }

    @Test
    void theRequestedValueIsSetSoARepeatChangesNothing() {
        Note note = createNote("twice");

        assertThat(star(note.getId(), true).getStarred()).isTrue();
        assertThat(star(note.getId(), true).getStarred()).isTrue();
        assertThat(legacyColumn(note.getId())).isTrue();
        assertThat(star(note.getId(), false).getStarred()).isFalse();
        assertThat(star(note.getId(), false).getStarred()).isFalse();
        assertThat(legacyColumn(note.getId())).isFalse();
        assertThat(get(note.getId()).getVersion()).isEqualTo(note.getVersion());
    }

    @Test
    void eachPersonHasTheirOwnStarAndViewingIsEnough() {
        String noteId = createNote("shared").getId();
        share(noteId, OTHER, SharePermission.SHARE_PERMISSION_VIEW);

        actAs(OTHER);
        assertThat(star(noteId, true).getStarred()).isTrue();
        assertThat(listedIds(starredOnly())).containsExactly(noteId);
        assertThat(legacyColumn(noteId)).isFalse();

        actAs(OWNER);
        assertThat(get(noteId).getStarred()).isFalse();
        assertThat(listedIds(starredOnly())).isEmpty();

        actAs(THIRD);
        refused(ConnectCode.NOT_FOUND, "ToggleStar",
                ToggleStarRequest.newBuilder().setNoteId(noteId).setStarred(true));
        assertThat(listedIds(starredOnly())).isEmpty();
    }

    @Test
    void theInboxHoldsOnlyTheCallersOwnNotesOutsideAnyNotebook() {
        String loose = createNote("loose").getId();
        createNote("filed", createNotebook("box"), paragraph("b1", "x"));
        actAs(OTHER);
        String theirs = createNote("theirs").getId();
        share(theirs, OWNER, SharePermission.SHARE_PERMISSION_EDIT);

        actAs(OWNER);

        assertThat(listedIds(ListNotesRequest.newBuilder().setInboxOnly(true))).containsExactly(loose);
    }
}
