package com.example.notesjava.common.web;

import com.example.notesjava.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ProbeIT extends AbstractIntegrationTest {

    @LocalServerPort
    private int port;

    @Test
    void theRunningServiceAnswersEveryProbeWithoutAToken() throws Exception {
        for (String path : new String[]{"/livez", "/readyz", "/healthz", "/actuator/health",
                "/actuator/health/liveness", "/actuator/health/readiness"}) {
            HttpResponse<String> response = HttpClient.newHttpClient().send(
                    HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).GET().build(),
                    HttpResponse.BodyHandlers.ofString());

            assertThat(response.statusCode()).as(path).isEqualTo(200);
        }
    }
}
