package com.example.notesjava.note.api;

import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.repository.GroupRepository;
import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.repository.NoteRepository;
import com.example.notesjava.share.domain.Share;
import com.example.notesjava.share.repository.ShareRepository;
import com.example.notesjava.support.AbstractIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.ObjectMapper;

import java.util.UUID;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class LegacyNoteAccessIT extends AbstractIntegrationTest {

    private static final UUID FAMILY = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID OWNER = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID OTHER = UUID.fromString("33333333-3333-3333-3333-333333333333");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private NoteRepository notes;

    @Autowired
    private GroupRepository groups;

    @Autowired
    private ShareRepository shares;

    @BeforeEach
    void clearRows() {
        shares.deleteAll();
        notes.deleteAll();
        groups.deleteAll();
    }

    @Test
    void privateNotesAreHiddenAndImmutableToAnotherFamilyMember() throws Exception {
        long noteId = createNote(OWNER, "private note", null);

        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/notes").with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isEmpty());
        updateNote(OTHER, noteId).andExpect(status().isNotFound());
        connect(OTHER, "UpdateNote", updateNoteBody(noteId)).andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "DeleteNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isNotFound());
    }

    @Test
    void directShareRolesControlLegacyReadAndMutation() throws Exception {
        long noteId = createNote(OWNER, "shared note", null);
        shares.saveAndFlush(Share.forNote(FAMILY, noteId, OTHER, Share.VIEW, OWNER));

        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canEdit").value(false));
        connect(OTHER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.canEdit").value(false));
        updateNote(OTHER, noteId).andExpect(status().isNotFound());
        connect(OTHER, "UpdateNote", updateNoteBody(noteId)).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "DeleteNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isForbidden());

        shares.deleteAll();
        shares.saveAndFlush(Share.forNote(FAMILY, noteId, OTHER, Share.EDIT, OWNER));
        updateNote(OTHER, noteId).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("updated"));
        connect(OTHER, "UpdateNote", updateNoteBody(noteId, 1)).andExpect(status().isOk())
                .andExpect(jsonPath("$.note.title").value("updated"));
        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "DeleteNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isForbidden());
    }

    @Test
    void notebookViewAndEditRolesMatchConnectAndLegacyRestForFilingEditingAndManagement() throws Exception {
        Group notebook = Group.of(FAMILY, "owner notebook");
        notebook.owner(OWNER);
        notebook = groups.saveAndFlush(notebook);
        Group secondNotebook = Group.of(FAMILY, "second owner notebook");
        secondNotebook.owner(OWNER);
        secondNotebook = groups.saveAndFlush(secondNotebook);
        long noteId = createNote(OWNER, "notebook note", notebook.getId());
        shares.saveAndFlush(Share.forNotebook(FAMILY, notebook.getId(), OTHER, Share.VIEW, OWNER));

        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canEdit").value(false));
        connect(OTHER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.canEdit").value(false));
        mockMvc.perform(get("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canFile").value(false))
                .andExpect(jsonPath("$.canManage").value(false));
        connect(OTHER, "ListNotebooks", "{}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.notebooks[?(@.id == '" + notebook.getId() + "')]").isNotEmpty());
        mockMvc.perform(put("/api/groups/{id}", notebook.getId()).with(caller(OTHER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"nope\",\"color\":\"BLUE\"}"))
                .andExpect(status().isNotFound());
        connect(OTHER, "UpdateNotebook", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"name\":\"nope\"}")
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "DeleteNotebook", "{\"notebookId\":\"" + notebook.getId() + "\"}")
                .andExpect(status().isForbidden());

        updateNote(OTHER, noteId).andExpect(status().isNotFound());
        connect(OTHER, "UpdateNote", updateNoteBody(noteId)).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNotFound());

        shares.deleteAll();
        shares.saveAndFlush(Share.forNotebook(FAMILY, notebook.getId(), OTHER, Share.EDIT, OWNER));
        shares.saveAndFlush(Share.forNotebook(FAMILY, secondNotebook.getId(), OTHER, Share.EDIT, OWNER));
        mockMvc.perform(get("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canFile").value(true))
                .andExpect(jsonPath("$.canManage").value(false));
        connect(OTHER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.canEdit").value(true));
        updateNoteInNotebook(OTHER, noteId, notebook.getId()).andExpect(status().isOk());
        connect(OTHER, "UpdateNote", updateNoteBody(noteId, 1)).andExpect(status().isOk());
        createNote(OTHER, "REST filed note", notebook.getId());
        connect(OTHER, "CreateNote", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"title\":\"Connect filed note\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.notebookId").value(String.valueOf(notebook.getId())));
        connect(OTHER, "DeleteNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isForbidden());
        updateNoteInNotebook(OTHER, noteId, secondNotebook.getId()).andExpect(status().isNotFound());
        connect(OTHER, "MoveNote", "{\"noteId\":\"" + noteId + "\",\"notebookId\":\""
                        + secondNotebook.getId() + "\"}")
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/groups/{id}", notebook.getId()).with(caller(OTHER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"nope\",\"color\":\"BLUE\"}"))
                .andExpect(status().isNotFound());
        connect(OTHER, "UpdateNotebook", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"name\":\"nope\"}")
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isNotFound());
        connect(OTHER, "DeleteNotebook", "{\"notebookId\":\"" + notebook.getId() + "\"}")
                .andExpect(status().isForbidden());

    }

    @Test
    void viewNotebookShareCannotFileNotesOverEitherTransport() throws Exception {
        Group notebook = Group.of(FAMILY, "view-only notebook");
        notebook.owner(OWNER);
        notebook = groups.saveAndFlush(notebook);
        shares.saveAndFlush(Share.forNotebook(FAMILY, notebook.getId(), OTHER, Share.VIEW, OWNER));

        mockMvc.perform(post("/api/notes").with(caller(OTHER)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"REST filing attempt\",\"content\":\"body\",\"groupId\":"
                                + notebook.getId() + "}"))
                .andExpect(status().isNotFound());
        connect(OTHER, "CreateNote", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"title\":\"Connect filing attempt\"}")
                .andExpect(status().isForbidden());
    }

    @Test
    void notebookOwnerCanMoveNotesOverEitherTransport() throws Exception {
        Group source = Group.of(FAMILY, "source notebook");
        source.owner(OWNER);
        source = groups.saveAndFlush(source);
        Group target = Group.of(FAMILY, "target notebook");
        target.owner(OWNER);
        target = groups.saveAndFlush(target);
        long noteId = createNote(OWNER, "movable note", source.getId());

        updateNoteInNotebook(OWNER, noteId, target.getId()).andExpect(status().isOk())
                .andExpect(jsonPath("$.groupId").value(target.getId()));
        connect(OWNER, "MoveNote", "{\"noteId\":\"" + noteId + "\",\"notebookId\":\""
                        + source.getId() + "\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.notebookId").value(String.valueOf(source.getId())));
    }

    @Test
    void ownerlessLegacyNotesRemainVisibleAndMutableToFamilyMembers() throws Exception {
        Note legacy = Note.of(FAMILY, "ownerless legacy", "old content", null);
        long noteId = notes.saveAndFlush(legacy).getId();

        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canEdit").value(true));
        connect(OTHER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.note.canEdit").value(true));
        updateNote(OTHER, noteId).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("updated"));
        connect(OTHER, "UpdateNote", updateNoteBody(noteId, 1)).andExpect(status().isOk());
        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OTHER)))
                .andExpect(status().isNoContent());
    }

    @Test
    void ownerlessLegacyNotebooksRemainVisibleFileableAndManageableOverBothTransports() throws Exception {
        Group notebook = groups.saveAndFlush(Group.of(FAMILY, "ownerless legacy notebook"));

        mockMvc.perform(get("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canFile").value(true))
                .andExpect(jsonPath("$.canManage").value(true));
        connect(OTHER, "ListNotebooks", "{}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.notebooks[?(@.id == '" + notebook.getId() + "')]").isNotEmpty());
        createNote(OTHER, "filed legacy REST", notebook.getId());
        connect(OTHER, "CreateNote", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"title\":\"filed legacy Connect\"}")
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/groups/{id}", notebook.getId()).with(caller(OTHER))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"renamed legacy\",\"color\":\"BLUE\"}"))
                .andExpect(status().isOk());
        connect(OTHER, "UpdateNotebook", "{\"notebookId\":\"" + notebook.getId()
                        + "\",\"name\":\"renamed legacy\"}")
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/groups/{id}", notebook.getId()).with(caller(OTHER)))
                .andExpect(status().isNoContent());
    }

    @Test
    void legacyDeleteMovesTheNoteToTheTrashThatConnectCanRestore() throws Exception {
        long noteId = createNote(OWNER, "legacy delete", null);

        mockMvc.perform(delete("/api/notes/{id}", noteId).with(caller(OWNER)))
                .andExpect(status().isNoContent());

        org.assertj.core.api.Assertions.assertThat(notes.findById(noteId).orElseThrow().isTrashed()).isTrue();
        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OWNER)))
                .andExpect(status().isNotFound());
        updateNote(OWNER, noteId).andExpect(status().isNotFound());
        connect(OWNER, "RestoreNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/notes/{id}", noteId).with(caller(OWNER)))
                .andExpect(status().isOk());
    }

    @Test
    void legacyUpdateKeepsAVersionAndIsVisibleToConnectClients() throws Exception {
        long noteId = createNote(OWNER, "legacy edit", null);
        connect(OWNER, "UpdateNote", updateNoteBody(noteId, 0)).andExpect(status().isOk());

        updateNote(OWNER, noteId).andExpect(status().isOk());

        connect(OWNER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(jsonPath("$.note.blocks[0].text").value("new body"));
        connect(OWNER, "ListNoteVersions", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(jsonPath("$.versions[0].preview").value("updated"));
    }

    @Test
    void legacyUpdateWithoutContentKeepsTheText() throws Exception {
        long noteId = createNote(OWNER, "keep my text", null);

        for (String title : new String[]{"keep my text", "renamed"}) {
            mockMvc.perform(put("/api/notes/{id}", noteId).with(caller(OWNER))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"" + title + "\",\"status\":\"ACTIVE\",\"priority\":\"HIGH\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content").value("body"));
        }

        connect(OWNER, "GetNote", "{\"noteId\":\"" + noteId + "\"}")
                .andExpect(jsonPath("$.note.title").value("renamed"))
                .andExpect(jsonPath("$.note.blocks[0].text").value("body"));
    }

    private long createNote(UUID user, String title, Long groupId) throws Exception {
        var body = objectMapper.createObjectNode()
                .put("title", title)
                .put("content", "body");
        if (groupId != null) {
            body.put("groupId", groupId);
        }
        MvcResult result = mockMvc.perform(post("/api/notes").with(caller(user))
                        .contentType(MediaType.APPLICATION_JSON).content(body.toString()))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asLong();
    }

    private org.springframework.test.web.servlet.request.RequestPostProcessor caller(UUID user) {
        return jwt().jwt(token -> token.subject(user.toString()).claim("family_id", FAMILY.toString()));
    }

    private ResultActions updateNote(UUID user, long noteId) throws Exception {
        return mockMvc.perform(put("/api/notes/{id}", noteId).with(caller(user))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title":"updated","content":"new body","status":"ACTIVE","priority":"NORMAL"}
                """));
    }

    private ResultActions updateNoteInNotebook(UUID user, long noteId, long notebookId) throws Exception {
        return mockMvc.perform(put("/api/notes/{id}", noteId).with(caller(user))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"updated\",\"content\":\"new body\",\"status\":\"ACTIVE\","
                        + "\"priority\":\"NORMAL\",\"groupId\":" + notebookId + "}"));
    }

    private ResultActions connect(UUID user, String procedure, String body) throws Exception {
        return mockMvc.perform(post("/notes.v1.NotesService/{procedure}", procedure).with(caller(user))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static String updateNoteBody(long noteId) {
        return "{\"noteId\":\"" + noteId
                + "\",\"title\":\"updated\",\"blocks\":[{\"id\":\"b1\",\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"updated\"}]}";
    }

    private static String updateNoteBody(long noteId, long expectedVersion) {
        return "{\"noteId\":\"" + noteId + "\",\"expectedVersion\":" + expectedVersion
                + ",\"title\":\"updated\",\"blocks\":[{\"id\":\"b1\",\"type\":\"BLOCK_TYPE_PARAGRAPH\",\"text\":\"updated\"}]}";
    }
}
