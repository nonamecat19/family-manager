package com.example.notesjava.support;

import com.example.notesjava.common.connect.ConnectCode;
import com.example.notesjava.common.connect.ConnectException;
import com.example.notesjava.common.security.Caller;
import com.example.notesjava.common.security.CallerContext;
import com.example.notesjava.note.rpc.NotesRpcService;
import com.google.protobuf.Message;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.BlockType;
import com.nnc.familymanager.notes.v1.CreateNoteRequest;
import com.nnc.familymanager.notes.v1.CreateNoteResponse;
import com.nnc.familymanager.notes.v1.CreateNotebookRequest;
import com.nnc.familymanager.notes.v1.CreateNotebookResponse;
import com.nnc.familymanager.notes.v1.GetNoteRequest;
import com.nnc.familymanager.notes.v1.GetNoteResponse;
import com.nnc.familymanager.notes.v1.ListNotesRequest;
import com.nnc.familymanager.notes.v1.ListNotesResponse;
import com.nnc.familymanager.notes.v1.Note;
import com.nnc.familymanager.notes.v1.ShareNoteRequest;
import com.nnc.familymanager.notes.v1.SharePermission;
import com.nnc.familymanager.notes.v1.ShareSubject;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.Mockito.when;

@SpringBootTest
public abstract class RpcIntegrationTest extends AbstractIntegrationTest {

    protected static final String OWNER = "11111111-1111-1111-1111-111111111111";
    protected static final String OTHER = "33333333-3333-3333-3333-333333333333";
    protected static final String THIRD = "44444444-4444-4444-4444-444444444444";

    @Autowired
    protected NotesRpcService rpc;

    @Autowired
    protected JdbcTemplate jdbc;

    @MockitoBean
    protected CallerContext callers;

    protected UUID family;

    @BeforeEach
    void freshFamily() {
        family = UUID.randomUUID();
        actAs(OWNER);
    }

    protected void actAs(String userId) {
        when(callers.require()).thenReturn(new Caller(userId, family, userId + "@example.test"));
        when(callers.requireFamilyId()).thenReturn(family);
    }

    @SuppressWarnings("unchecked")
    protected <T extends Message> T call(String method, Message.Builder request) {
        return (T) rpc.procedure(method).invoke(request.build());
    }

    protected void refused(ConnectCode code, String method, Message.Builder request) {
        ConnectException thrown = catchThrowableOfType(ConnectException.class, () -> call(method, request));
        assertThat(thrown).as(method).isNotNull();
        assertThat(thrown.code()).as(method).isEqualTo(code);
    }

    protected static Block paragraph(String id, String text) {
        return Block.newBuilder().setId(id).setType(BlockType.BLOCK_TYPE_PARAGRAPH).setText(text).build();
    }

    protected Note createNote(String title, String notebookId, Block... blocks) {
        CreateNoteResponse response = call("CreateNote", CreateNoteRequest.newBuilder()
                .setTitle(title)
                .setNotebookId(notebookId)
                .addAllBlocks(List.of(blocks)));
        return response.getNote();
    }

    protected Note createNote(String title) {
        return createNote(title, "", paragraph("b1", "body of " + title));
    }

    protected String createNotebook(String name) {
        CreateNotebookResponse response = call("CreateNotebook", CreateNotebookRequest.newBuilder().setName(name));
        return response.getNotebook().getId();
    }

    protected Note get(String noteId) {
        GetNoteResponse response = call("GetNote", GetNoteRequest.newBuilder().setNoteId(noteId));
        return response.getNote();
    }

    protected List<Note> list(ListNotesRequest.Builder request) {
        ListNotesResponse response = call("ListNotes", request);
        return response.getNotesList();
    }

    protected List<String> listedIds(ListNotesRequest.Builder request) {
        return list(request).stream().map(Note::getId).toList();
    }

    protected void share(String noteId, String member, SharePermission permission) {
        call("ShareNote", ShareNoteRequest.newBuilder()
                .setNoteId(noteId)
                .setSubject(ShareSubject.SHARE_SUBJECT_MEMBER)
                .setMemberUserId(member)
                .setPermission(permission));
    }
}
