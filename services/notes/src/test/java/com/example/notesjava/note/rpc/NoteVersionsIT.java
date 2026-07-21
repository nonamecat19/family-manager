package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.note.service.NoteVersions;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.GetNoteVersionRequest;
import com.nnc.familymanager.notes.v1.GetNoteVersionResponse;
import com.nnc.familymanager.notes.v1.ListNoteVersionsRequest;
import com.nnc.familymanager.notes.v1.ListNoteVersionsResponse;
import com.nnc.familymanager.notes.v1.ListSharesRequest;
import com.nnc.familymanager.notes.v1.ListSharesResponse;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.NoteVersion;
import com.nnc.familymanager.notes.v1.RestoreNoteVersionRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteVersionResponse;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.UnshareRequest;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import com.nnc.familymanager.notes.v1.UpdateNoteResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class NoteVersionsIT extends RpcIntegrationTest {

    @Autowired
    private NoteVersions versions;

    private Note update(Note note, String text) {
        UpdateNoteResponse response = call("UpdateNote", UpdateNoteRequest.newBuilder()
                .setNoteId(note.getId())
                .setExpectedVersion(note.getVersion())
                .addBlocks(paragraph("b1", text)));
        return response.getNote();
    }

    private List<NoteVersion> history(String noteId) {
        ListNoteVersionsResponse response = call("ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(noteId));
        return response.getVersionsList();
    }

    private RestoreNoteVersionRequest.Builder restore(String noteId, String versionId) {
        return RestoreNoteVersionRequest.newBuilder().setNoteId(noteId).setVersionId(versionId);
    }

    @Test
    void everyReplacementKeepsThePreviousTextAndRestoringKeepsTheCurrentOne() {
        Note note = createNote("recipe", "", paragraph("b1", "one"));
        note = update(note, "two");
        note = update(note, "three");

        assertThat(history(note.getId())).extracting(NoteVersion::getPreview).containsExactly("two", "one");

        String oldest = history(note.getId()).get(1).getId();
        GetNoteVersionResponse read = call("GetNoteVersion", GetNoteVersionRequest.newBuilder()
                .setNoteId(note.getId()).setVersionId(oldest));
        assertThat(read.getVersion().getBlocksList()).extracting(block -> block.getText()).containsExactly("one");

        RestoreNoteVersionResponse restored = call("RestoreNoteVersion", restore(note.getId(), oldest));

        assertThat(restored.getNote().getPreview()).isEqualTo("one");
        assertThat(restored.getNote().getVersion()).isGreaterThan(note.getVersion());
        assertThat(history(note.getId())).extracting(NoteVersion::getPreview).containsExactly("three", "two", "one");
    }

    @Test
    void savingTheSameContentAddsNoVersion() {
        Note note = createNote("quiet", "", paragraph("b1", "same"));

        update(note, "same");

        assertThat(history(note.getId())).isEmpty();
    }

    @Test
    void pagesThroughHistory() {
        Note note = createNote("long", "", paragraph("b1", "0"));
        for (int i = 1; i <= 3; i++) {
            note = update(note, String.valueOf(i));
        }

        ListNoteVersionsResponse first = call("ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(note.getId()).setPageSize(2));
        ListNoteVersionsResponse second = call("ListNoteVersions", ListNoteVersionsRequest.newBuilder()
                .setNoteId(note.getId()).setPageSize(2).setPageToken(first.getNextPageToken()));

        assertThat(first.getVersionsList()).extracting(NoteVersion::getPreview).containsExactly("2", "1");
        assertThat(second.getVersionsList()).extracting(NoteVersion::getPreview).containsExactly("0");
        assertThat(second.getNextPageToken()).isEmpty();
    }

    @Test
    void onlyPeopleWhoMayEditSeeHistoryAndLosingAccessRemovesIt() {
        Note note = update(createNote("private", "", paragraph("b1", "secret draft")), "public");
        String noteId = note.getId();
        String versionId = history(noteId).getFirst().getId();
        share(noteId, OTHER, SharePermission.SHARE_PERMISSION_VIEW);

        actAs(OTHER);
        refused(ConnectCode.PERMISSION_DENIED, "ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(noteId));
        refused(ConnectCode.PERMISSION_DENIED, "GetNoteVersion",
                GetNoteVersionRequest.newBuilder().setNoteId(noteId).setVersionId(versionId));
        refused(ConnectCode.PERMISSION_DENIED, "RestoreNoteVersion", restore(noteId, versionId));

        actAs(THIRD);
        refused(ConnectCode.NOT_FOUND, "ListNoteVersions", ListNoteVersionsRequest.newBuilder().setNoteId(noteId));

        actAs(OWNER);
        share(noteId, OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        actAs(OTHER);
        assertThat(history(noteId)).hasSize(1);

        actAs(OWNER);
        ListSharesResponse shares = call("ListShares", ListSharesRequest.newBuilder().setNoteId(noteId));
        call("Unshare", UnshareRequest.newBuilder().setNoteId(noteId)
                .setShareId(shares.getShares(0).getId()));
        actAs(OTHER);
        refused(ConnectCode.NOT_FOUND, "GetNoteVersion",
                GetNoteVersionRequest.newBuilder().setNoteId(noteId).setVersionId(versionId));
    }

    @Test
    void aVersionOfAnotherNoteCannotBeReadThroughOneYouCanEdit() {
        Note secret = update(createNote("secret", "", paragraph("b1", "hidden")), "changed");
        String secretVersion = history(secret.getId()).getFirst().getId();

        actAs(OTHER);
        Note own = createNote("mine");

        refused(ConnectCode.NOT_FOUND, "GetNoteVersion",
                GetNoteVersionRequest.newBuilder().setNoteId(own.getId()).setVersionId(secretVersion));
        refused(ConnectCode.NOT_FOUND, "RestoreNoteVersion", restore(own.getId(), secretVersion));
    }

    @Test
    void aTrashedNoteHasNoReachableHistory() {
        Note note = update(createNote("binned", "", paragraph("b1", "a")), "b");
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));

        refused(ConnectCode.NOT_FOUND, "ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(note.getId()));
    }

    @Test
    void versionsLiveNinetyDaysButTheNewestTwentyStay() {
        Note note = createNote("old", "", paragraph("b1", "0"));
        for (int i = 1; i <= NoteVersions.ALWAYS_KEPT + 5; i++) {
            note = update(note, String.valueOf(i));
        }
        jdbc.update("UPDATE note_versions SET created_at = now() - interval '91 days' WHERE note_id = ?",
                Long.valueOf(note.getId()));

        versions.prune();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM note_versions WHERE note_id = ?", Integer.class,
                Long.valueOf(note.getId()))).isEqualTo(NoteVersions.ALWAYS_KEPT);
    }
}
