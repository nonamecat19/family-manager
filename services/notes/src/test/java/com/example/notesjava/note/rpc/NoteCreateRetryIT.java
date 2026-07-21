package com.example.notesjava.note.rpc;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.support.RpcIntegrationTest;
import com.nnc.familymanager.notes.v1.CreateNoteRequest;
import com.nnc.familymanager.notes.v1.CreateNoteResponse;
import com.nnc.familymanager.notes.v1.DeleteNoteRequest;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class NoteCreateRetryIT extends RpcIntegrationTest {

    private String create(String clientId, String title) {
        CreateNoteResponse response = call("CreateNote",
                CreateNoteRequest.newBuilder().setClientId(clientId).setTitle(title));
        return response.getNote().getId();
    }

    @Test
    void aRetriedCreateReturnsTheFirstNote() {
        String first = create("c-1", "milk");

        assertThat(create("c-1", "milk")).isEqualTo(first);
        assertThat(listedIds(ListNotesRequest.newBuilder())).containsExactly(first);
        assertThat(create("c-2", "milk")).isNotEqualTo(first);
        assertThat(create("", "milk")).isNotEqualTo(create("", "milk"));
    }

    @Test
    void aClientIdBelongsToOnePersonAndSurvivesTheTrash() {
        String mine = create("same", "mine");
        actAs(OTHER);
        assertThat(create("same", "theirs")).isNotEqualTo(mine);

        actAs(OWNER);
        call("DeleteNote", DeleteNoteRequest.newBuilder().setNoteId(mine));
        assertThat(create("same", "mine")).isEqualTo(mine);
        assertThat(listedIds(ListNotesRequest.newBuilder())).isEmpty();
    }

    @Test
    void concurrentRetriesCreateOneNote() throws Exception {
        try (var pool = Executors.newFixedThreadPool(8)) {
            List<String> ids = pool.invokeAll(IntStream.range(0, 16)
                            .<java.util.concurrent.Callable<String>>mapToObj(i -> () -> create("burst", "once"))
                            .toList())
                    .stream()
                    .map(future -> {
                        try {
                            return future.get();
                        } catch (Exception ex) {
                            throw new IllegalStateException(ex);
                        }
                    })
                    .toList();
            assertThat(ids).containsOnly(ids.getFirst());
        }
    }

    @Test
    void anOverlongClientIdIsRefused() {
        refused(ConnectCode.INVALID_ARGUMENT, "CreateNote",
                CreateNoteRequest.newBuilder().setClientId("x".repeat(201)).setTitle("t"));
    }
}
