package com.example.notesjava.member;

import com.example.notesjava.support.AbstractIntegrationTest;
import com.nnc.familymanager.common.v1.ErrorReason;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Base64;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@SpringBootTest
@AutoConfigureMockMvc
class MembershipIT extends AbstractIntegrationTest {

    private static final UUID MEMBER = UUID.fromString("33333333-3333-3333-3333-333333333333");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MemberProjection projection;

    private UUID family;

    @BeforeEach
    void freshFamily() {
        family = UUID.randomUUID();
    }

    @Test
    void aTokenIsAcceptedWhenNoRevisionIsRecorded() throws Exception {
        assertThat(listNotes(token(MEMBER, 0L)).getResponse().getStatus()).isEqualTo(200);
        assertThat(listNotes(token(MEMBER, null)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void removalRefusesTheTokenIssuedBeforeIt() throws Exception {
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 2));
        assertThat(listNotes(token(MEMBER, 2L)).getResponse().getStatus()).isEqualTo(200);

        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, MEMBER, 3));

        assertStale(listNotes(token(MEMBER, 2L)));
        assertStale(listNotes(token(MEMBER, null)));
        assertThat(mockMvc.perform(get("/api/notes").with(token(MEMBER, 2L))).andReturn()
                .getResponse().getStatus()).isEqualTo(403);
        assertThat(mockMvc.perform(get("/api/groups").with(token(MEMBER, 2L))).andReturn()
                .getResponse().getStatus()).isEqualTo(403);
    }

    @Test
    void aTokenIssuedAfterRejoiningIsAccepted() throws Exception {
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 2));
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, MEMBER, 3));
        assertStale(listNotes(token(MEMBER, 2L)));

        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 4));

        assertThat(listNotes(token(MEMBER, 4L)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void aLateJoinDoesNotUndoANewerRemoval() throws Exception {
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, MEMBER, 3));
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 2));
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 2));

        assertStale(listNotes(token(MEMBER, 2L)));
    }

    @Test
    void aLateRemovalDoesNotRefuseTheRejoinedMember() throws Exception {
        projection.handle(MemberProjection.JOINED, MemberPayloads.joined(family, MEMBER, 4));
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, MEMBER, 3));

        assertThat(listNotes(token(MEMBER, 4L)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void aRemovalInAnotherFamilyDoesNotTouchThisOne() throws Exception {
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(UUID.randomUUID(), MEMBER, 3));

        assertThat(listNotes(token(MEMBER, 1L)).getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void malformedEventsAreDropped() throws Exception {
        projection.handle(MemberProjection.REMOVED, new byte[] {(byte) 0x0a, (byte) 0x05, 'x'});
        projection.handle(MemberProjection.REMOVED, MemberPayloads.removed(family, MEMBER, 0));
        projection.handle("family.member.invited", MemberPayloads.removed(family, MEMBER, 9));

        assertThat(listNotes(token(MEMBER, 1L)).getResponse().getStatus()).isEqualTo(200);
    }

    private MvcResult listNotes(RequestPostProcessor caller) throws Exception {
        return mockMvc.perform(post("/notes.v1.NotesService/ListNotes").with(caller)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn();
    }

    private void assertStale(MvcResult result) throws Exception {
        assertThat(result.getResponse().getStatus()).isEqualTo(412);
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsByteArray());
        assertThat(body.get("code").asString()).isEqualTo("failed_precondition");
        ErrorReason reason = ErrorReason.parseFrom(
                Base64.getDecoder().decode(body.get("details").get(0).get("value").asString()));
        assertThat(reason.getReason()).isEqualTo("membership_stale");
    }

    private RequestPostProcessor token(UUID user, Long generation) {
        return jwt().jwt(token -> {
            token.subject(user.toString()).claim("family_id", family.toString());
            if (generation != null) {
                token.claim("membership_generation", generation);
            }
        });
    }
}
