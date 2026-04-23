package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.DeleteNotebookRequest;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.ListNoteVersionsRequest;
import com.nnc.familymanager.notes.v1.ListNotebooksRequest;
import com.nnc.familymanager.notes.v1.ListNotebooksResponse;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import com.nnc.familymanager.notes.v1.ListSharesRequest;
import com.nnc.familymanager.notes.v1.ListSharesResponse;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.Notebook;
import com.nnc.familymanager.notes.v1.SearchRequest;
import com.nnc.familymanager.notes.v1.SearchResponse;
import com.nnc.familymanager.notes.v1.Share;
import com.nnc.familymanager.notes.v1.ShareNotebookRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import com.nnc.familymanager.notes.v1.UnshareRequest;
import com.nnc.familymanager.notes.v1.UpdateNotebookRequest;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

class HomeNotebookIT extends RpcIntegrationTest {

    private List<Notebook> notebooks() {
        ListNotebooksResponse response = call("ListNotebooks", ListNotebooksRequest.newBuilder());
        return response.getNotebooksList();
    }

    private Notebook home() {
        return notebooks().getFirst();
    }

    private List<Share> sharesOf(String notebookId) {
        ListSharesResponse response = call("ListShares", ListSharesRequest.newBuilder().setNotebookId(notebookId));
        return response.getSharesList();
    }

    private void unshareFamily(String notebookId) {
        call("Unshare", UnshareRequest.newBuilder().setNotebookId(notebookId)
                .setShareId(sharesOf(notebookId).getFirst().getId()));
    }

    @Test
    void theFirstOpenCreatesOneHomeSharedWithTheFamilyForEditing() {
        Notebook home = home();

        assertThat(home.getName()).isEqualTo("\u0414\u0456\u043c");
        assertThat(home.getOwnerUserId()).isEqualTo(OWNER);
        assertThat(sharesOf(home.getId())).singleElement().satisfies(share -> {
            assertThat(share.getSubject()).isEqualTo(ShareSubject.SHARE_SUBJECT_FAMILY);
            assertThat(share.getPermission()).isEqualTo(SharePermission.SHARE_PERMISSION_EDIT);
        });
        actAs(OTHER);
        assertThat(notebooks()).extracting(Notebook::getId).containsExactly(home.getId());
    }

    @Test
    void theNameFollowsTheCreatorsLanguage() {
        when(callers.locale()).thenReturn("en-GB");

        assertThat(home().getName()).isEqualTo("Home");
    }

    @Test
    void withoutALocaleClaimTheNameFollowsTheRequestedLanguage() {
        when(callers.locale()).thenReturn(null);

        ListNotebooksResponse response = call("ListNotebooks", ListNotebooksRequest.newBuilder().setLocale("en-US"));

        assertThat(response.getNotebooksList().getFirst().getName()).isEqualTo("Home");
    }

    @Test
    void theClaimWinsOverTheRequestedLanguage() {
        when(callers.locale()).thenReturn("uk");

        ListNotebooksResponse response = call("ListNotebooks", ListNotebooksRequest.newBuilder().setLocale("en"));

        assertThat(response.getNotebooksList().getFirst().getName()).isEqualTo("\u0414\u0456\u043c");
    }

    @Test
    void concurrentFirstOpensCreateOneHome() throws Exception {
        try (var pool = Executors.newFixedThreadPool(8)) {
            for (var future : pool.invokeAll(IntStream.range(0, 16)
                    .<Callable<List<Notebook>>>mapToObj(i -> this::notebooks)
                    .toList())) {
                assertThat(future.get()).hasSize(1);
            }
        }

        assertThat(jdbc.queryForObject("SELECT count(*) FROM \"groups\" WHERE family_id = ?", Integer.class, family))
                .isEqualTo(1);
    }

    @Test
    void whateverAnyoneCreatesInHomeTheFamilySeesAtOnce() {
        String home = home().getId();
        actAs(OTHER);
        Note note = createNote("groceries", home, paragraph("b1", "kefir"));

        for (String member : List.of(OWNER, THIRD)) {
            actAs(member);
            assertThat(get(note.getId()).getCanEdit()).isTrue();
            assertThat(get(note.getId()).getShared()).isTrue();
            assertThat(listedIds(ListNotesRequest.newBuilder().setNotebookId(home))).containsExactly(note.getId());
            SearchResponse search = call("Search", SearchRequest.newBuilder().setQuery("kefir"));
            assertThat(search.getHitsCount()).isEqualTo(1);
            call("ListNoteVersions", ListNoteVersionsRequest.newBuilder().setNoteId(note.getId()));
        }
    }

    @Test
    void existingNotesStayWhereTheyWereAndStayPrivate() {
        String before = createNote("diary").getId();

        home();

        assertThat(get(before).getNotebookId()).isEmpty();
        actAs(OTHER);
        refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(before));
    }

    @Test
    void unsharingHomeMakesEachNotePrivateToItsOwnerAgain() {
        String home = home().getId();
        actAs(OTHER);
        String theirs = createNote("theirs", home, paragraph("b1", "x")).getId();

        actAs(OWNER);
        unshareFamily(home);

        refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(theirs));
        assertThat(listedIds(ListNotesRequest.newBuilder())).doesNotContain(theirs);
        call("ShareNotebook", ShareNotebookRequest.newBuilder().setNotebookId(home)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER).setMemberUserId(THIRD)
                .setPermission(SharePermission.SHARE_PERMISSION_EDIT));
        actAs(THIRD);
        refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(theirs));
        assertThat(listedIds(ListNotesRequest.newBuilder())).doesNotContain(theirs);
        actAs(OTHER);
        assertThat(get(theirs).getTitle()).isEqualTo("theirs");
    }

    @Test
    void aViewOnlyHomeLetsTheFamilyReadButNotWrite() {
        String home = home().getId();
        actAs(OTHER);
        String theirs = createNote("theirs", home, paragraph("b1", "x")).getId();
        actAs(OWNER);
        call("ShareNotebook", ShareNotebookRequest.newBuilder().setNotebookId(home)
                .setSubject(ShareSubject.SHARE_SUBJECT_FAMILY)
                .setPermission(SharePermission.SHARE_PERMISSION_VIEW));

        actAs(THIRD);

        assertThat(get(theirs).getCanEdit()).isFalse();
        refused(ConnectCode.PERMISSION_DENIED, "ListNoteVersions",
                ListNoteVersionsRequest.newBuilder().setNoteId(theirs));
    }

    @Test
    void homeCanBeRenamedAndOnceDeletedIsNotRecreated() {
        String home = home().getId();
        actAs(OTHER);
        String theirs = createNote("theirs", home, paragraph("b1", "x")).getId();
        refused(ConnectCode.PERMISSION_DENIED, "UpdateNotebook",
                UpdateNotebookRequest.newBuilder().setNotebookId(home).setName("mine"));

        actAs(OWNER);
        call("UpdateNotebook", UpdateNotebookRequest.newBuilder().setNotebookId(home).setName("Kitchen"));
        assertThat(notebooks()).extracting(Notebook::getName).containsExactly("Kitchen");
        call("DeleteNotebook", DeleteNotebookRequest.newBuilder().setNotebookId(home));

        assertThat(notebooks()).isEmpty();
        actAs(OTHER);
        assertThat(get(theirs).getNotebookId()).isEmpty();
    }

    @Test
    void anotherFamilyCannotReachThisHome() {
        String home = home().getId();
        String note = createNote("ours", home, paragraph("b1", "x")).getId();

        family = java.util.UUID.randomUUID();
        actAs(THIRD);

        assertThat(notebooks()).extracting(Notebook::getId).hasSize(1).doesNotContain(home);
        refused(ConnectCode.NOT_FOUND, "GetNote", GetNoteRequest.newBuilder().setNoteId(note));
    }
}
