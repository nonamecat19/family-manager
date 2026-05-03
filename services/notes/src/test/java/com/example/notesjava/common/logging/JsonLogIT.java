package com.example.notesjava.common.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import com.example.notesjava.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(properties = "NOTES_LOG_JSON=true")
class JsonLogIT extends AbstractIntegrationTest {

    @Autowired
    private Environment environment;

    @Test
    void theSwitchSelectsTheJsonFormat() {
        assertThat(environment.getProperty("logging.structured.format.console"))
                .isEqualTo(JsonLogFormat.class.getName());
    }

    @Test
    void linesUseTheFieldNamesOfTheGoServices() {
        Logger logger = new LoggerContext().getLogger("probe");
        LoggingEvent event = new LoggingEvent(Logger.class.getName(), logger, Level.WARN, "something {}",
                new IllegalStateException("why"), new Object[]{"happened"});
        event.setMDCPropertyMap(Map.of("traceId", "4bf92f3577b34da6a3ce929d0e0e4736", "spanId", "00f067aa0ba902b7",
                "request_id", "abc"));

        JsonNode json = new ObjectMapper().readTree(new JsonLogFormat().format(event));

        assertThat(json.get("level").asString()).isEqualTo("WARN");
        assertThat(json.get("msg").asString()).isEqualTo("something happened");
        assertThat(json.get("service").asString()).isEqualTo("notes");
        assertThat(json.get("time").asString()).endsWith("Z");
        assertThat(json.get("trace_id").asString()).isEqualTo("4bf92f3577b34da6a3ce929d0e0e4736");
        assertThat(json.get("span_id").asString()).isEqualTo("00f067aa0ba902b7");
        assertThat(json.get("request_id").asString()).isEqualTo("abc");
        assertThat(json.get("error").asString()).isEqualTo("java.lang.IllegalStateException: why");
    }
}
