package com.example.notesjava.common.logging;

import com.example.notesjava.support.AbstractIntegrationTest;
import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationRegistry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(properties = "NOTES_LOG_JSON=true")
@ExtendWith(OutputCaptureExtension.class)
class JsonLogIT extends AbstractIntegrationTest {

    private static final Logger log = LoggerFactory.getLogger(JsonLogIT.class);

    @Autowired
    private ObservationRegistry observations;

    @Test
    void linesUseTheFieldNamesOfTheGoServices(CapturedOutput output) {
        Observation.createNotStarted("probe.logging", observations)
                .observe(() -> log.warn("something {}", "happened", new IllegalStateException("why")));

        String line = output.getOut().lines().filter(text -> text.contains("something happened")).findFirst()
                .orElseThrow();
        JsonNode json = new ObjectMapper().readTree(line);

        assertThat(json.get("level").asString()).isEqualTo("WARN");
        assertThat(json.get("msg").asString()).isEqualTo("something happened");
        assertThat(json.get("service").asString()).isEqualTo("notes");
        assertThat(json.get("time").asString()).endsWith("Z");
        assertThat(json.get("trace_id").asString()).hasSize(32);
        assertThat(json.get("span_id").asString()).hasSize(16);
        assertThat(json.get("error").asString()).isEqualTo("java.lang.IllegalStateException: why");
    }
}
