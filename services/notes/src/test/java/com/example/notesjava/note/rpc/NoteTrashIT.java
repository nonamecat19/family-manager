package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.note.service.NoteTrash;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.AddCommentRequest;
import com.nnc.familymanager.notes.v1.AddCommentResponse;
import com.nnc.familymanager.notes.v1.ArchiveNoteRequest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.DeleteNotebookRequest;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.ListActivityRequest;
import com.nnc.familymanager.notes.v1.ListActivityResponse;
import com.nnc.familymanager.notes.v1.ListCommentsRequest;
import com.nnc.familymanager.notes.v1.ListCommentsResponse;
import com.nnc.familymanager.notes.v1.ListNotebooksRequest;
import com.nnc.familymanager.notes.v1.ListNotebooksResponse;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import com.nnc.familymanager.notes.v1.ListSharedWithMeRequest;
import com.nnc.familymanager.notes.v1.ListSharedWithMeResponse;
import com.nnc.familymanager.notes.v1.ListSharesRequest;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.PurgeNoteRequest;
import com.nnc.familymanager.notes.v1.ResolveCommentRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteResponse;
import com.nnc.familymanager.notes.v1.SearchRequest;
import com.nnc.familymanager.notes.v1.SearchResponse;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import com.nnc.familymanager.notes.v1.UpdateNoteRequest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;

class NoteTrashIT extends RpcIntegrationTest {

    @Autowired
    private NoteTrash trash;

    private void delete(String noteId) {
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(noteId));
    }

    private void age(String noteId, int days) {
        jdbc.update("UPDATE notes SET deleted_at = now() - make_interval(days => ?) WHERE id = ?",
                days, Long.valueOf(noteId));
    }

    private int rows(String table, String noteId) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table + " WHERE note_id = ?",
                Integer.class, Long.valueOf(noteId));
    }

    private ListNotesRequest.Builder inTrash() {
        return ListNotesRequest.newBuilder().setTrashedOnly(true);
    }

    @Test
    void aDeletedNoteIsHiddenEverywhereAndKeptOnlyInTheOwnersTrash() {
        String notebook = createNotebook("kitchen");
        Note note = createNote("pantry", notebook, paragraph("b1", "buckwheat"));
        String id = note.getId();
        share(id, OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        AddCommentResponse comment = call("AddComment", AddCommentRequest.newBuilder().setNoteId(id).setBody("hi"));

        delete(id);

        for (String user : new String[]{OWNER, OTHER}) {
            actAs(user);
            assertThat(listedIds(ListNotesRequest.newBuilder().setIncludeArchived(true))).doesNotContain(id);
            assertThat(listedIds(ListNotesRequest.newBuilder().setArchivedOnly(true))).doesNotContain(id);
            SearchResponse search = call("Search", SearchRequest.newBuilder().setQuery("buckwheat"));
            assertThat(search.getHitsList()).isEmpty();
            ListSharedWithMeResponse shared = call("ListSharedWithMe", ListSharedWithMeRequest.newBuilder());
            assertThat(shared.getNotesList()).isEmpty();
            ListCommentsResponse comments = call("ListComments", ListCommentsRequest.newBuilder().setNoteId(id));
            assertThat(comments.getCommentsList()).isEmpty();
            ListActivityResponse activity = call("ListActivity", ListActivityRequest.newBuilder().setNoteId(id));
            assertThat(activity.getActivityList()).isEmpty();
            refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(id));
            refused(ConnectCode.NOT_FOUND, "UpdateNote", UpdateNoteRequest.newBuilder().setNoteId(id));
            refused(ConnectCode.NOT_FOUND, "ArchiveNote", ArchiveNoteRequest.newBuilder().setNoteId(id));
            refused(ConnectCode.NOT_FOUND, "DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(id));
            refused(ConnectCode.NOT_FOUND, "ListShares", ListSharesRequest.newBuilder().setNoteId(id));
            refused(ConnectCode.NOT_FOUND, "AddComment",
                    AddCommentRequest.newBuilder().setNoteId(id).setBody("late"));
            refused(ConnectCode.NOT_FOUND, "ResolveComment",
                    ResolveCommentRequest.newBuilder().setCommentId(comment.getComment().getId()));
            refused(ConnectCode.NOT_FOUND, "ShareNote", ShareNoteRequest.newBuilder()
                    .setNoteId(id).setSubject(ShareSubject.SHARE_SUBJECT_FAMILY));
        }

        actAs(OWNER);
        ListNotebooksResponse notebooks = call("ListNotebooks", ListNotebooksRequest.newBuilder());
        assertThat(notebooks.getNotebooksList())
                .filteredOn(book -> book.getId().equals(notebook))
                .singleElement()
                .satisfies(book -> assertThat(book.getNoteCount()).isZero());
        assertThat(list(inTrash()))
                .singleElement()
                .satisfies(trashed -> {
                    assertThat(trashed.getId()).isEqualTo(id);
                    assertThat(trashed.hasDeletedAt()).isTrue();
                    assertThat(trashed.getCanEdit()).isFalse();
                });

        actAs(OTHER);
        assertThat(list(inTrash())).isEmpty();
        refused(ConnectCode.NOT_FOUND, "RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(id));
        refused(ConnectCode.NOT_FOUND, "PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(id));
    }

    @Test
    void restoringBringsTheNoteBackWithItsSharesAndIsSafeToRepeat() {
        String id = createNote("restore me").getId();
        share(id, OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        delete(id);

        for (int i = 0; i < 2; i++) {
            RestoreNoteResponse restored = call("RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(id));
            assertThat(restored.getNote().hasDeletedAt()).isFalse();
        }

        assertThat(list(inTrash())).isEmpty();
        actAs(OTHER);
        assertThat(get(id).getTitle()).isEqualTo("restore me");
    }

    @Test
    void purgingNeedsTheTrashAndRemovesEverythingTheNoteOwned() {
        String id = createNote("gone").getId();
        share(id, OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        call("AddComment", AddCommentRequest.newBuilder().setNoteId(id).setBody("hi"));
        refused(ConnectCode.FAILED_PRECONDITION, "PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(id));

        delete(id);
        call("PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(id));

        assertThat(rows("shares", id) + rows("note_comments", id) + rows("note_activity", id)).isZero();
        refused(ConnectCode.NOT_FOUND, "RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(id));
    }

    @Test
    void theTrashKeepsThirtyDays() {
        String fresh = createNote("fresh").getId();
        String expired = createNote("expired").getId();
        String live = createNote("live").getId();
        delete(fresh);
        delete(expired);
        age(fresh, 29);
        age(expired, 31);

        assertThat(listedIds(inTrash())).containsExactly(fresh);
        refused(ConnectCode.NOT_FOUND, "RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(expired));

        trash.purgeExpired();

        assertThat(jdbc.queryForList("SELECT id::text FROM notes WHERE family_id = ?", String.class, family))
                .containsExactlyInAnyOrder(fresh, live);
    }

    @Test
    void purgingAParentLeavesItsChildNotes() {
        String parent = createNote("parent").getId();
        String child = createNote("child").getId();
        jdbc.update("UPDATE notes SET parent_id = ? WHERE id = ?", Long.valueOf(parent), Long.valueOf(child));

        delete(parent);
        assertThat(get(child).getTitle()).isEqualTo("child");
        age(parent, 31);
        trash.purgeExpired();

        assertThat(get(child).getTitle()).isEqualTo("child");
    }

    @Test
    void deletingANotebookMovesItsNotesToTheInboxIncludingTrashedOnes() {
        String notebook = createNotebook("temporary");
        String kept = createNote("kept", notebook, paragraph("b1", "a")).getId();
        String binned = createNote("binned", notebook, paragraph("b1", "b")).getId();
        delete(binned);

        call("DeleteNotebook", DeleteNotebookRequest.newBuilder().setNotebookId(notebook));

        assertThat(get(kept).getNotebookId()).isEmpty();
        call("RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(binned));
        assertThat(get(binned).getNotebookId()).isEmpty();
    }
}
