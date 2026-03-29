package com.example.notesjava.member;

import com.example.notesjava.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@SpringBootTest(properties = {"notes.events.nats-url=nats://127.0.0.1:1", "notes.events.interval=PT1H"})
@AutoConfigureMockMvc
class UnreachableNatsIT extends AbstractIntegrationTest {

    @Autowired
    private MemberSubscriber subscriber;

    @Autowired
    private MockMvc mockMvc;

    @Test
    void theServiceStartsAndServesWhileTheBrokerIsDown() throws Exception {
        assertThat(subscriber.isRunning()).isTrue();
        assertThat(subscriber.isSubscribed()).isFalse();

        int status = mockMvc.perform(post("/notes.v1.NotesService/ListNotes")
                        .with(jwt().jwt(token -> token.subject("33333333-3333-3333-3333-333333333333")
                                .claim("family_id", "22222222-2222-2222-2222-222222222222")))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andReturn().getResponse().getStatus();
        assertThat(status).isEqualTo(200);
    }
}
