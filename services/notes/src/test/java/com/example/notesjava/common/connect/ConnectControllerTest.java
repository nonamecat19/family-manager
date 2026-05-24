package com.example.notesjava.common.connect;

import com.example.notesjava.common.security.SecurityConfig;
import com.jayway.jsonpath.JsonPath;
import com.nnc.familymanager.common.v1.ErrorReason;
import com.nnc.familymanager.notes.v1.Block;
import com.nnc.familymanager.notes.v1.CreateNoteRequest;
import com.nnc.familymanager.notes.v1.CreateNoteResponse;
import com.nnc.familymanager.notes.v1.ListNotebooksRequest;
import com.nnc.familymanager.notes.v1.ListNotebooksResponse;
import com.nnc.familymanager.notes.v1.Notebook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.Base64;
import java.util.Map;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(ConnectController.class)
@Import({SecurityConfig.class, ConnectControllerTest.Fixtures.class})
class ConnectControllerTest {

    private static final String LIST_NOTEBOOKS = "/notes.v1.NotesService/ListNotebooks";

    private static final RequestPostProcessor CALLER = jwt().jwt(token -> token
            .subject("11111111-1111-1111-1111-111111111111")
            .claim("family_id", "22222222-2222-2222-2222-222222222222"));

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private FakeNotesService notes;

    @BeforeEach
    void reset() {
        notes.answer(request -> ListNotebooksResponse.newBuilder()
                .addNotebooks(Notebook.newBuilder().setId("7").setName("Kitchen").setNoteCount(2))
                .build());
    }

    @Test
    void anUnauthenticatedCallIs401() throws Exception {
        mockMvc.perform(post(LIST_NOTEBOOKS).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void aProcedureAnswersWithProtoJson() throws Exception {
        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.notebooks[0].id").value("7"))
                .andExpect(jsonPath("$.notebooks[0].name").value("Kitchen"))
                .andExpect(jsonPath("$.notebooks[0].noteCount").value(2));
    }

    @Test
    void anUnknownProcedureIsUnimplemented() throws Exception {
        mockMvc.perform(post("/notes.v1.NotesService/Nope").with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotImplemented())
                .andExpect(jsonPath("$.code").value("unimplemented"));
    }

    @Test
    void anUnknownServiceIsUnimplemented() throws Exception {
        mockMvc.perform(post("/shopping.v1.ShoppingService/ListItems").with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotImplemented())
                .andExpect(jsonPath("$.code").value("unimplemented"));
    }

    @Test
    void aReasonTravelsAsAnErrorDetail() throws Exception {
        notes.answer(request -> {
            throw ConnectException.invalidArgument("too long").because("text_too_long", Map.of("max", "10"));
        });

        String body = mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details[0].type").value("common.v1.ErrorReason"))
                .andReturn().getResponse().getContentAsString();

        String value = JsonPath.read(body, "$.details[0].value");
        assertThat(value).doesNotContain("=");
        ErrorReason detail = ErrorReason.parseFrom(Base64.getDecoder().decode(value));
        assertThat(detail.getReason()).isEqualTo("text_too_long");
        assertThat(detail.getParamsMap()).containsExactly(Map.entry("max", "10"));
    }

    @Test
    void anErrorWithoutAReasonHasNoDetails() throws Exception {
        notes.answer(request -> {
            throw ConnectException.invalidArgument("page_token is not valid");
        });

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details").doesNotExist());
    }

    @Test
    void aDomainErrorKeepsItsConnectCode() throws Exception {
        notes.answer(request -> {
            throw ConnectException.notFound("that notebook does not exist");
        });

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("not_found"))
                .andExpect(jsonPath("$.message").value("that notebook does not exist"));
    }

    @Test
    void malformedJsonIsAnInvalidArgumentNotACrash() throws Exception {
        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"notebooks\": "))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_argument"));
    }

    @Test
    void unknownFieldsAreIgnoredRatherThanRejected() throws Exception {
        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"somethingNewer\":true}"))
                .andExpect(status().isOk());
    }

    @Test
    void aBinaryProtobufCallIsAnsweredInBinary() throws Exception {
        byte[] request = ListNotebooksRequest.getDefaultInstance().toByteArray();

        byte[] body = mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType("application/proto").content(request))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "application/proto"))
                .andReturn().getResponse().getContentAsByteArray();

        ListNotebooksResponse response = ListNotebooksResponse.parseFrom(body);
        assertThat(response.getNotebooks(0).getName()).isEqualTo("Kitchen");
    }

    @Test
    void anErrorOnABinaryCallIsStillJson() throws Exception {
        notes.answer(request -> {
            throw ConnectException.notFound("that notebook does not exist");
        });

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType("application/proto")
                        .content(ListNotebooksRequest.getDefaultInstance().toByteArray()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("not_found"));
    }

    @Test
    void anUnexpectedFailureStaysOpaque() throws Exception {
        notes.answer(request -> {
            throw new IllegalStateException("connection reset by peer at 10.0.0.5");
        });

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("internal"))
                .andExpect(jsonPath("$.message").value("internal error"));
    }

    @Test
    void aBodyOverTheCapIsResourceExhaustedBeforeItReachesAProcedure() throws Exception {
        notes.answer(request -> {
            throw new IllegalStateException("an oversized body must never be parsed");
        });

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType("application/proto")
                        .content(new byte[ConnectController.MAX_BODY_BYTES + 1]))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("resource_exhausted"));
    }

    @Test
    void aBodyAtTheCapIsStillParsed() throws Exception {
        byte[] body = new byte[ConnectController.MAX_BODY_BYTES];
        java.util.Arrays.fill(body, (byte) ' ');
        body[0] = '{';
        body[body.length - 1] = '}';

        mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
    }

    @Test
    void storageThatCannotBeReachedIsUnavailableNotInternal() throws Exception {
        notes.answer(request -> {
            throw new com.example.notesjava.common.error.StorageUnavailableException(
                    "storage: stat object: connection refused", new java.io.IOException("connection refused"));
        });

        String body = mockMvc.perform(post(LIST_NOTEBOOKS).with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("unavailable"))
                .andExpect(jsonPath("$.message").value("file storage is unavailable"))
                .andReturn().getResponse().getContentAsString();

        String value = JsonPath.read(body, "$.details[0].value");
        assertThat(ErrorReason.parseFrom(Base64.getDecoder().decode(value)).getReason())
                .isEqualTo("image_storage_unavailable");
    }

    @Test
    void textWithANulCharacterIsAnInvalidArgumentBeforeItReachesAProcedure() throws Exception {
        notes.created.set(0);

        mockMvc.perform(post("/notes.v1.NotesService/CreateNote").with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"notebookId\":\"1\",\"title\":\"bad\\u0000title\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_argument"));

        byte[] nested = CreateNoteRequest.newBuilder().setNotebookId("1").setTitle("fine")
                .addBlocks(Block.newBuilder().setId("b1").setText("a\u0000b")).build().toByteArray();
        mockMvc.perform(post("/notes.v1.NotesService/CreateNote").with(CALLER)
                        .contentType("application/proto").content(nested))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_argument"));

        assertThat(notes.created.get()).isZero();
    }

    @Test
    void ordinaryTextStillReachesTheProcedure() throws Exception {
        notes.created.set(0);

        mockMvc.perform(post("/notes.v1.NotesService/CreateNote").with(CALLER)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"notebookId\":\"1\",\"title\":\"Борщ\\tз\\nсметаною\",\"blocks\":[{\"id\":\"b1\",\"text\":\"✓\"}]}"))
                .andExpect(status().isOk());

        assertThat(notes.created.get()).isEqualTo(1);
    }

    static class FakeNotesService extends ConnectService {

        private volatile java.util.function.Function<ListNotebooksRequest, ListNotebooksResponse> handler;

        final java.util.concurrent.atomic.AtomicInteger created = new java.util.concurrent.atomic.AtomicInteger();

        FakeNotesService() {
            register("ListNotebooks", ListNotebooksRequest.getDefaultInstance(),
                    (ListNotebooksRequest request) -> handler.apply(request));
            register("CreateNote", CreateNoteRequest.getDefaultInstance(),
                    (CreateNoteRequest request) -> {
                        created.incrementAndGet();
                        return CreateNoteResponse.getDefaultInstance();
                    });
        }

        void answer(java.util.function.Function<ListNotebooksRequest, ListNotebooksResponse> next) {
            this.handler = next;
        }

        @Override
        public String serviceName() {
            return "notes.v1.NotesService";
        }
    }

    @TestConfiguration
    static class Fixtures {

        @Bean
        FakeNotesService fakeNotesService() {
            return new FakeNotesService();
        }
    }
}
