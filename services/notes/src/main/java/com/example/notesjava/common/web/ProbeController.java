package com.example.notesjava.common.web;

import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.sql.DataSource;
import java.sql.Connection;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@RestController
public class ProbeController {

    private static final Duration DATABASE_TIMEOUT = Duration.ofSeconds(2);

    private final ApplicationAvailability availability;
    private final DataSource dataSource;
    private final Executor executor = task -> Thread.ofVirtual().name("readiness-probe").start(task);

    public ProbeController(ApplicationAvailability availability, DataSource dataSource) {
        this.availability = availability;
        this.dataSource = dataSource;
    }

    @GetMapping(path = "/livez", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<String> livez() {
        return ResponseEntity.ok("ok");
    }

    @GetMapping(path = "/readyz", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<String> readyz() throws InterruptedException {
        if (availability.getReadinessState() != ReadinessState.ACCEPTING_TRAFFIC) {
            return unavailable("shutting down");
        }
        if (!databaseAnswers()) {
            return unavailable("db unavailable");
        }
        return ResponseEntity.ok("ok");
    }

    private boolean databaseAnswers() throws InterruptedException {
        try {
            return CompletableFuture.supplyAsync(this::ping, executor)
                    .get(DATABASE_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
        } catch (ExecutionException | TimeoutException ex) {
            return false;
        }
    }

    private boolean ping() {
        try (Connection connection = dataSource.getConnection()) {
            return connection.isValid(Math.toIntExact(DATABASE_TIMEOUT.toSeconds()));
        } catch (Exception ex) {
            return false;
        }
    }

    private static ResponseEntity<String> unavailable(String reason) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(reason);
    }
}
