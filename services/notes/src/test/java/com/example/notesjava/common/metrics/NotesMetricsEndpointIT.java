package com.example.notesjava.common.metrics;

import com.example.notesjava.note.repository.NoteRepository;
import com.example.notesjava.support.AbstractIntegrationTest;
import io.micrometer.core.instrument.MeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.lang.management.ManagementFactory;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class NotesMetricsEndpointIT extends AbstractIntegrationTest {

    private static final Pattern LABEL = Pattern.compile(
            "([a-zA-Z_][a-zA-Z0-9_]*)=\"((?:[^\"\\\\]|\\\\.)*)\"");
    private static final Pattern UUID_VALUE = Pattern.compile(
            "(?i)\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b");
    private static final Pattern SQL_VALUE = Pattern.compile(
            "(?i)\\b(select|insert|update|delete|from|where|join)\\b");
    private static final Pattern URL_VALUE = Pattern.compile("(?i)https?://");

    @LocalServerPort
    private int port;

    @Autowired
    private MeterRegistry registry;

    @Autowired
    private NoteRepository noteRepository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Test
    void exposesPoolRepositoryTransactionRequestAndJvmMetrics() throws Exception {
        noteRepository.count();
        new TransactionTemplate(transactionManager).execute(status -> null);
        HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/healthz")).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        System.gc();
        Thread.sleep(100);

        assertThat(registry.find("hikaricp.connections.active").gauge()).isNotNull();
        assertThat(registry.find("hikaricp.connections.acquire").timer()).isNotNull();
        assertThat(registry.find("notes.repository.invocations").timer()).isNotNull();
        assertThat(registry.find("notes.transaction.duration").timer()).isNotNull();
        assertThat(registry.find("http.server.requests").timer()).isNotNull();
        assertThat(registry.find("jvm.memory.used").gauge()).isNotNull();
        assertThat(registry.find("jvm.gc.pause").timer()).isNotNull();

        HttpResponse<String> scrape = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/actuator/prometheus")).GET().build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(scrape.statusCode()).isEqualTo(200);
        assertThat(scrape.body()).contains("hikaricp_connections_active", "hikaricp_connections_max",
                "hikaricp_connections_pending", "notes_repository_invocations_seconds",
                "notes_transaction_duration_seconds", "http_server_requests_seconds", "jvm_memory_used_bytes",
                "jvm_gc_pause_seconds");
        assertThat(registry.get("hikaricp.connections.max").gauge().value()).isEqualTo(10);
        assertSafeLabels(scrape.body());
    }

    private void assertSafeLabels(String scrape) {
        for (String line : scrape.lines().toList()) {
            String metric = line.substring(0, line.indexOf('{') >= 0 ? line.indexOf('{') : line.indexOf(' '));
            if (!isRelevant(metric)) {
                continue;
            }
            Map<String, String> labels = labels(line);
            Set<String> keys = labels.keySet();
            if (metric.startsWith("hikaricp_")) {
                assertThat(keys).containsExactly("pool");
                assertThat(labels.get("pool")).matches("HikariPool-[1-9][0-9]?");
            } else if (metric.startsWith("notes_repository_invocations_seconds")) {
                assertThat(keys).containsExactlyInAnyOrder("repository", "operation", "outcome");
                assertThat(labels.get("repository")).isIn("NoteRepository", "NoteActivityRepository",
                        "NoteCommentRepository", "GroupRepository", "ShareRepository");
                assertThat(labels.get("operation")).isIn("read", "write", "delete", "other");
                assertThat(labels.get("outcome")).isIn("success", "error", "canceled", "running");
            } else if (metric.startsWith("notes_transaction_duration_seconds")) {
                assertThat(keys).containsExactly("outcome");
                assertThat(labels.get("outcome")).isIn("success", "error", "rollback");
            } else if (metric.startsWith("http_server_requests_seconds")) {
                assertThat(keys).containsExactlyInAnyOrder("error", "exception", "method", "outcome", "status", "uri");
                assertThat(labels.get("error")).isEqualTo("none");
                assertThat(labels.get("exception")).isEqualTo("none");
                assertThat(labels.get("method")).isEqualTo("GET");
                assertThat(labels.get("outcome")).isIn("SUCCESS", "CLIENT_ERROR");
                assertThat(labels.get("status")).isIn("200", "401");
                assertThat(labels.get("uri")).isIn("/healthz", "/actuator/prometheus", "/actuator/metrics");
            } else if (metric.startsWith("jvm_memory_used_bytes")) {
                assertThat(keys).containsExactlyInAnyOrder("area", "id");
                assertThat(labels.get("area")).isIn("heap", "nonheap");
                assertThat(labels.get("id")).isIn(ManagementFactory.getMemoryPoolMXBeans().stream()
                        .map(bean -> bean.getName()).toList());
            } else if (metric.startsWith("jvm_gc_pause_seconds")) {
                assertThat(keys).containsExactlyInAnyOrder("action", "cause", "gc");
                assertThat(labels.get("action")).matches("end of (minor|major) GC");
                assertThat(labels.get("cause")).isIn("System.gc()", "G1CollectFull", "G1 Evacuation Pause",
                        "G1 Humongous Allocation", "Metadata GC Threshold", "G1 Preventive Collection",
                        "G1 Periodic Collection", "G1 Compaction Pause", "Allocation Failure",
                        "GCLocker Initiated GC", "Heap Inspection Initiated GC", "Diagnostic Command");
                assertThat(labels.get("gc")).isIn(ManagementFactory.getGarbageCollectorMXBeans().stream()
                        .map(bean -> bean.getName()).toList());
            }
            labels.values().forEach(this::assertNoSensitiveValue);
        }
    }

    private boolean isRelevant(String metric) {
        return metric.startsWith("hikaricp_") || metric.startsWith("notes_repository_invocations_seconds")
                || metric.startsWith("notes_transaction_duration_seconds")
                || metric.startsWith("http_server_requests_seconds") || metric.startsWith("jvm_memory_used_bytes")
                || metric.startsWith("jvm_gc_pause_seconds");
    }

    private Map<String, String> labels(String line) {
        int start = line.indexOf('{');
        if (start < 0) {
            return Map.of();
        }
        int end = line.indexOf('}', start);
        String source = line.substring(start + 1, end);
        Matcher matcher = LABEL.matcher(source);
        Map<String, String> labels = new HashMap<>();
        int cursor = 0;
        while (matcher.find()) {
            assertThat(source.substring(cursor, matcher.start())).isEqualTo(labels.isEmpty() ? "" : ",");
            assertThat(labels.put(matcher.group(1), matcher.group(2).replace("\\\"", "\"")
                    .replace("\\\\", "\\"))).isNull();
            cursor = matcher.end();
        }
        assertThat(source.substring(cursor)).isEmpty();
        return labels;
    }

    private void assertNoSensitiveValue(String value) {
        assertThat(value).doesNotMatch(UUID_VALUE).doesNotMatch(SQL_VALUE).doesNotMatch(URL_VALUE);
    }
}
