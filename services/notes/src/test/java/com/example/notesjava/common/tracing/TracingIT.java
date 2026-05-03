package com.example.notesjava.common.tracing;

import com.example.notesjava.support.AbstractIntegrationTest;
import io.micrometer.observation.Observation;
import io.micrometer.observation.ObservationRegistry;
import io.opentelemetry.exporter.otlp.http.trace.OtlpHttpSpanExporter;
import io.opentelemetry.sdk.common.CompletableResultCode;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SpanExporter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Collection;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"notes.events.nats-url=nats://127.0.0.1:1", "notes.events.interval=PT0.2S"})
@Import(TracingIT.Capture.class)
class TracingIT extends AbstractIntegrationTest {

    private static final String TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

    private static final List<SpanData> EXPORTED = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Capture {

        @Bean
        SpanExporter capturingExporter() {
            return new SpanExporter() {
                @Override
                public CompletableResultCode export(Collection<SpanData> spans) {
                    EXPORTED.addAll(spans);
                    return CompletableResultCode.ofSuccess();
                }

                @Override
                public CompletableResultCode flush() {
                    return CompletableResultCode.ofSuccess();
                }

                @Override
                public CompletableResultCode shutdown() {
                    return CompletableResultCode.ofSuccess();
                }
            };
        }
    }

    @LocalServerPort
    private int port;

    @Autowired
    private ApplicationContext context;

    @Autowired
    private SdkTracerProvider provider;

    @Autowired
    private ObservationRegistry observations;

    @Test
    void withoutAnEndpointNoOtlpExporterExists() {
        assertThat(context.getBeanNamesForType(OtlpHttpSpanExporter.class)).isEmpty();
    }

    @Test
    void aRequestContinuesTheCallersTraceAndProbesAreNotExported() throws Exception {
        EXPORTED.clear();
        send(HttpRequest.newBuilder(uri("/healthz")).GET());
        send(HttpRequest.newBuilder(uri("/actuator/health")).GET());
        send(HttpRequest.newBuilder(uri("/notes.v1.NotesService/ListNotes"))
                .header("traceparent", "00-" + TRACE_ID + "-00f067aa0ba902b7-00")
                .POST(HttpRequest.BodyPublishers.ofString("{}")));
        Thread.sleep(200);
        flush();

        assertThat(EXPORTED).extracting(SpanData::getTraceId).containsOnly(TRACE_ID);
        assertThat(EXPORTED).allSatisfy(span -> assertThat(span.getResource().getAttributes().asMap().toString())
                .contains("service.name=notes"));
    }

    @Test
    void scheduledTasksAreNotExported() throws Exception {
        EXPORTED.clear();
        Thread.sleep(1000);
        flush();

        assertThat(EXPORTED).isEmpty();
    }

    @Test
    void errorTextNeverLeavesTheService() {
        EXPORTED.clear();
        Observation observation = Observation.start("probe.failure", observations);
        observation.error(new IllegalStateException("insert into notes values ('private words')"));
        observation.stop();
        flush();

        assertThat(EXPORTED).hasSize(1);
        SpanData span = EXPORTED.getFirst();
        assertThat(span.getEvents()).isEmpty();
        assertThat(span.getStatus().getDescription()).isEmpty();
        assertThat(span.getName() + span.getAttributes()).doesNotContain("private words", "insert into");
    }

    private void flush() {
        provider.forceFlush().join(5, TimeUnit.SECONDS);
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private void send(HttpRequest.Builder request) throws Exception {
        HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString());
    }
}
