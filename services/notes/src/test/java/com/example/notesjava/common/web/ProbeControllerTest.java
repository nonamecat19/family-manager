package com.example.notesjava.common.web;

import com.example.notesjava.common.security.SecurityConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;

import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(ProbeController.class)
@Import(SecurityConfig.class)
class ProbeControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private ApplicationAvailability availability;

    @MockitoBean
    private DataSource dataSource;

    @Test
    void livenessIgnoresTheDatabaseAndShutdown() throws Exception {
        when(availability.getReadinessState()).thenReturn(ReadinessState.REFUSING_TRAFFIC);
        when(dataSource.getConnection()).thenThrow(new SQLException("down"));

        mockMvc.perform(get("/livez")).andExpect(status().isOk()).andExpect(content().string("ok"));
    }

    @Test
    void readinessNeedsTheDatabase() throws Exception {
        when(availability.getReadinessState()).thenReturn(ReadinessState.ACCEPTING_TRAFFIC);
        Connection connection = mock(Connection.class);
        when(connection.isValid(anyInt())).thenReturn(true);
        when(dataSource.getConnection()).thenReturn(connection).thenThrow(new SQLException("down"));

        mockMvc.perform(get("/readyz")).andExpect(status().isOk()).andExpect(content().string("ok"));
        mockMvc.perform(get("/readyz")).andExpect(status().isServiceUnavailable())
                .andExpect(content().string("db unavailable"));
    }

    @Test
    void readinessFailsWhileShuttingDown() throws Exception {
        when(availability.getReadinessState()).thenReturn(ReadinessState.REFUSING_TRAFFIC);

        mockMvc.perform(get("/readyz")).andExpect(status().isServiceUnavailable())
                .andExpect(content().string("shutting down"));
    }

    @Test
    void aDatabaseThatDoesNotAnswerInTimeIsNotReady() throws Exception {
        when(availability.getReadinessState()).thenReturn(ReadinessState.ACCEPTING_TRAFFIC);
        when(dataSource.getConnection()).thenAnswer(invocation -> {
            Thread.sleep(10_000);
            return null;
        });

        mockMvc.perform(get("/readyz")).andExpect(status().isServiceUnavailable());
    }
}
