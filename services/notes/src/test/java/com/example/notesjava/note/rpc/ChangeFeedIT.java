package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.note.service.NoteChanges;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.DeleteNotebookRequest;
import com.nnc.familymanager.notes.v1.ListNoteChangesRequest;
import com.nnc.familymanager.notes.v1.ListNoteChangesResponse;
import com.nnc.familymanager.notes.v1.ListSharesRequest;
import com.nnc.familymanager.notes.v1.ListSharesResponse;
import com.nnc.familymanager.notes.v1.MoveNoteRequest;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.Notebook;
import com.nnc.familymanager.notes.v1.PurgeNoteRequest;
import com.nnc.familymanager.notes.v1.RestoreNoteRequest;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.ShareNotebookRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import com.nnc.familymanager.notes.v1.ToggleStarRequest;
import com.nnc.familymanager.notes.v1.UnshareRequest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class ChangeFeedIT extends RpcIntegrationTest {

    @Autowired
    private NoteChanges changes;

    @Autowired
    private PlatformTransactionManager transactions;

    private record Sync(List<String> notes, List<String> notebooks, List<String> removedNotes,
                        List<String> removedNotebooks, String cursor) {
    }

    private ListNoteChangesResponse page(String cursor, int size) {
        return call("ListNoteChanges", ListNoteChangesRequest.newBuilder().setCursor(cursor).setPageSize(size));
    }

    private Sync sync(String cursor) {
        List<String> notes = new ArrayList<>();
        List<String> notebooks = new ArrayList<>();
        List<String> removedNotes = new ArrayList<>();
        List<String> removedNotebooks = new ArrayList<>();
        ListNoteChangesResponse response;
        String next = cursor;
        do {
            response = page(next, 2);
            response.getNotesList().forEach(note -> notes.add(note.getId()));
            response.getNotebooksList().forEach(notebook -> notebooks.add(notebook.getId()));
            removedNotes.addAll(response.getRemovedNoteIdsList());
            removedNotebooks.addAll(response.getRemovedNotebookIdsList());
            next = response.getNextCursor();
        } while (response.getHasMore());
        return new Sync(notes, notebooks, removedNotes, removedNotebooks, next);
    }

    private void unshare(String noteId, String notebookId) {
        ListSharesResponse shares = call("ListShares",
                ListSharesRequest.newBuilder().setNoteId(noteId).setNotebookId(notebookId));
        shares.getSharesList().forEach(share -> call("Unshare", UnshareRequest.newBuilder()
                .setNoteId(noteId).setNotebookId(notebookId).setShareId(share.getId())));
    }

    private void shareNotebook(String notebookId, String member) {
        call("ShareNotebook", ShareNotebookRequest.newBuilder()
                .setNotebookId(notebookId)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(member)
                .setPermission(SharePermission.SHARE_PERMISSION_VIEW));
    }

    private void edit(Note note) {
        jdbc.update("UPDATE notes SET title = title || '.' WHERE id = ?", Long.valueOf(note.getId()));
    }

    @Test
    void theFirstSyncReturnsEverythingVisibleAndLaterOnesOnlyWhatChanged() {
        String notebook = createNotebook("trips");
        Note first = createNote("first");
        Note second = createNote("second");
        Note third = createNote("third");

        Sync initial = sync("");
        assertThat(initial.notes()).containsExactlyInAnyOrder(first.getId(), second.getId(), third.getId());
        assertThat(initial.notebooks()).contains(notebook);
        assertThat(initial.removedNotes()).isEmpty();

        Sync quiet = sync(initial.cursor());
        assertThat(quiet.notes()).isEmpty();
        assertThat(quiet.removedNotes()).isEmpty();

        call("ToggleStar", ToggleStarRequest.newBuilder().setNoteId(second.getId()).setStarred(true));
        edit(third);
        Sync later = sync(quiet.cursor());
        assertThat(later.notes()).containsExactlyInAnyOrder(second.getId(), third.getId());
        assertThat(later.removedNotes()).isEmpty();
    }

    @Test
    void anotherMembersPrivateNotesNeverShowUpNotEvenAsRemovals() {
        Note secret = createNote("secret");
        String drawer = createNotebook("drawer");
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(createNote("binned").getId()));

        actAs(OTHER);
        Sync other = sync("");

        assertThat(other.notes()).isEmpty();
        assertThat(other.removedNotes()).isEmpty();
        assertThat(other.notebooks()).doesNotContain(drawer);
        assertThat(other.removedNotebooks()).isEmpty();
        assertThat(secret.getId()).isNotEmpty();
    }

    @Test
    void aFirstSyncDoesNotNameWhatWasWithdrawnBeforeIt() {
        sync("");
        Note once = createNote("shared with everyone for a while");
        call("ShareNote", ShareNoteRequest.newBuilder()
                .setNoteId(once.getId())
                .setSubject(ShareSubject.SHARE_SUBJECT_FAMILY)
                .setPermission(SharePermission.SHARE_PERMISSION_VIEW));
        unshare(once.getId(), "");

        actAs(THIRD);
        Sync newcomer = sync("");

        assertThat(newcomer.notes()).isEmpty();
        assertThat(newcomer.removedNotes()).isEmpty();

        Sync again = sync(newcomer.cursor());
        assertThat(again.notes()).isEmpty();
        assertThat(again.removedNotes()).isEmpty();
    }

    @Test
    void trashRestoreAndPurgeReachTheOwner() {
        Note note = createNote("short lived");
        String cursor = sync("").cursor();

        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        Sync trashed = sync(cursor);
        assertThat(trashed.removedNotes()).containsExactly(note.getId());

        call("RestoreNote", RestoreNoteRequest.newBuilder().setNoteId(note.getId()));
        Sync restored = sync(trashed.cursor());
        assertThat(restored.notes()).containsExactly(note.getId());

        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        call("PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(note.getId()));
        assertThat(sync(restored.cursor()).removedNotes()).containsExactly(note.getId());
    }

    @Test
    void losingANoteShareRemovesItOnceAndHidesLaterChanges() {
        Note note = createNote("shared for a while");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        actAs(OTHER);
        Sync seen = sync("");
        assertThat(seen.notes()).containsExactly(note.getId());

        actAs(OWNER);
        unshare(note.getId(), "");
        edit(note);
        actAs(OTHER);
        Sync revoked = sync(seen.cursor());
        assertThat(revoked.notes()).isEmpty();
        assertThat(revoked.removedNotes()).containsExactly(note.getId());
        assertThat(sync(seen.cursor()).removedNotes()).containsExactly(note.getId());

        actAs(OWNER);
        edit(note);
        actAs(OTHER);
        Sync after = sync(revoked.cursor());
        assertThat(after.notes()).isEmpty();
        assertThat(after.removedNotes()).isEmpty();
    }

    @Test
    void trashingASharedNoteRemovesItFromTheOtherMember() {
        Note note = createNote("to be binned");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_EDIT);
        actAs(OTHER);
        String cursor = sync("").cursor();

        actAs(OWNER);
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        call("PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(note.getId()));

        actAs(OTHER);
        assertThat(sync(cursor).removedNotes()).containsExactly(note.getId());
    }

    @Test
    void notebookSharesMovesAndDeletionRevokeAccess() {
        String shared = createNotebook("shared");
        String elsewhere = createNotebook("private");
        Note stays = createNote("stays", shared, paragraph("b1", "a"));
        Note leaves = createNote("leaves", shared, paragraph("b1", "b"));
        shareNotebook(shared, OTHER);
        actAs(OTHER);
        Sync seen = sync("");
        assertThat(seen.notes()).containsExactlyInAnyOrder(stays.getId(), leaves.getId());
        assertThat(seen.notebooks()).contains(shared);

        actAs(OWNER);
        call("MoveNote", MoveNoteRequest.newBuilder().setNoteId(leaves.getId()).setNotebookId(elsewhere));
        actAs(OTHER);
        Sync moved = sync(seen.cursor());
        assertThat(moved.removedNotes()).containsExactly(leaves.getId());
        assertThat(moved.notebooks()).doesNotContain(elsewhere);
        assertThat(moved.removedNotebooks()).isEmpty();

        actAs(OWNER);
        unshare("", shared);
        actAs(OTHER);
        Sync revoked = sync(moved.cursor());
        assertThat(revoked.removedNotes()).containsExactly(stays.getId());
        assertThat(revoked.removedNotebooks()).containsExactly(shared);

        actAs(OWNER);
        shareNotebook(shared, OTHER);
        actAs(OTHER);
        Sync again = sync(revoked.cursor());
        assertThat(again.notes()).containsExactly(stays.getId());

        actAs(OWNER);
        call("DeleteNotebook", DeleteNotebookRequest.newBuilder().setNotebookId(shared));
        actAs(OTHER);
        Sync deleted = sync(again.cursor());
        assertThat(deleted.removedNotes()).containsExactly(stays.getId());
        assertThat(deleted.removedNotebooks()).containsExactly(shared);
    }

    @Test
    void aRevocationIsStillDeliveredWhenTheNoteMovesBehindLaterPages() {
        Note note = createNote("revoked mid sync");
        share(note.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW);
        actAs(OTHER);
        String cursor = sync("").cursor();

        actAs(OWNER);
        List<Note> others = List.of(createNote("one"), createNote("two"), createNote("three"));
        others.forEach(other -> share(other.getId(), OTHER, SharePermission.SHARE_PERMISSION_VIEW));
        unshare(note.getId(), "");
        others.forEach(this::edit);
        edit(note);

        actAs(OTHER);
        ListNoteChangesResponse first = page(cursor, 3);
        assertThat(first.getHasMore()).isTrue();
        assertThat(first.getRemovedNoteIdsList()).isEmpty();
        Sync rest = sync(first.getNextCursor());
        assertThat(rest.removedNotes()).containsExactly(note.getId());
    }

    @Test
    void aWriteThatCommitsLateIsNotSkipped() throws Exception {
        Note slow = createNote("slow");
        Note fast = createNote("fast");
        String cursor = sync("").cursor();

        CountDownLatch written = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CompletableFuture<Void> open = CompletableFuture.runAsync(() ->
                new TransactionTemplate(transactions).executeWithoutResult(status -> {
                    edit(slow);
                    written.countDown();
                    try {
                        release.await(30, TimeUnit.SECONDS);
                    } catch (InterruptedException ex) {
                        throw new IllegalStateException(ex);
                    }
                }));
        assertThat(written.await(30, TimeUnit.SECONDS)).isTrue();
        edit(fast);
        Sync during = sync(cursor);
        release.countDown();
        open.get(30, TimeUnit.SECONDS);

        assertThat(during.notes()).containsExactly(fast.getId());
        assertThat(sync(during.cursor()).notes()).containsExactly(slow.getId());
    }

    @Test
    void aCursorFromSomeoneElseAnotherFamilyOrTooLongAgoIsRefused() {
        createNote("mine");
        String cursor = sync("").cursor();

        actAs(OTHER);
        refused(ConnectCode.FAILED_PRECONDITION, "ListNoteChanges",
                ListNoteChangesRequest.newBuilder().setCursor(cursor));
        actAs(OWNER);
        refused(ConnectCode.INVALID_ARGUMENT, "ListNoteChanges",
                ListNoteChangesRequest.newBuilder().setCursor("nonsense"));
        ChangeCursor decoded = ChangeCursor.decode(cursor);
        ChangeCursor old = new ChangeCursor(decoded.familyId(), decoded.userId(), decoded.after(),
                decoded.caughtUp(), Instant.now().minus(NoteChanges.REMOVALS_REMEMBERED).minus(Duration.ofDays(1)));
        refused(ConnectCode.FAILED_PRECONDITION, "ListNoteChanges",
                ListNoteChangesRequest.newBuilder().setCursor(old.encode()));
        family = UUID.randomUUID();
        actAs(OWNER);
        refused(ConnectCode.FAILED_PRECONDITION, "ListNoteChanges",
                ListNoteChangesRequest.newBuilder().setCursor(cursor));
    }

    @Test
    void recordsOfPurgedNotesAreForgottenAfterNinetyDays() {
        Note note = createNote("gone");
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(note.getId()));
        call("PurgeNote", PurgeNoteRequest.newBuilder().setNoteId(note.getId()));
        Long id = Long.valueOf(note.getId());

        changes.forgetOldRemovals();
        assertThat(records(id)).isEqualTo(1);

        jdbc.update("UPDATE note_changes SET changed_at = now() - INTERVAL '91 days' WHERE family_id = ?", family);
        changes.forgetOldRemovals();
        assertThat(records(id)).isZero();
    }

    private int records(Long noteId) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM note_changes WHERE family_id = ? AND kind = 1 AND entity_id = ?",
                Integer.class, family, noteId);
    }
}
