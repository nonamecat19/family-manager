package com.example.notesjava.attachment;

import com.example.notesjava.image.StorageProperties;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.OptionalLong;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class UploadSizeLimitIT {

    static final GenericContainer<?> SEAWEEDFS = new GenericContainer<>(
            "chrislusf/seaweedfs:4.56@sha256:01e431db4f26c46be5c9a038e52931e7a067066b4d1fa3cbf08f720481f8466d")
            .withCommand("server", "-ip=127.0.0.1", "-ip.bind=127.0.0.1", "-s3", "-s3.ip.bind=0.0.0.0",
                    "-s3.port=9000", "-s3.port.iceberg=0", "-s3.port.lance=0", "-master.telemetry=false")
            .withEnv("AWS_ACCESS_KEY_ID", "probe-access")
            .withEnv("AWS_SECRET_ACCESS_KEY", "probe-secret")
            .withExposedPorts(9000)
            .waitingFor(Wait.forHttp("/healthz").forPort(9000).withStartupTimeout(Duration.ofMinutes(2)));

    private static AttachmentStore store;
    private static final HttpClient http = HttpClient.newHttpClient();

    @BeforeAll
    static void start() {
        SEAWEEDFS.start();
        String endpoint = SEAWEEDFS.getHost() + ":" + SEAWEEDFS.getMappedPort(9000);
        store = new AttachmentStore(new StorageProperties("minio", endpoint, "probe-access", "probe-secret",
                false, "notes", "", "size-limit-attachments"));
    }

    @Test
    void theSignedUrlCarriesTheDeclaredSize() {
        String url = store.uploadUrl("uploads/" + UUID.randomUUID(), Duration.ofMinutes(10), 1024);

        assertThat(url).contains("X-Amz-SignedHeaders=content-length%3Bhost");
    }

    @Test
    void anUploadOfTheDeclaredSizeIsStored() throws Exception {
        String key = "uploads/" + UUID.randomUUID();

        int status = put(store.uploadUrl(key, Duration.ofMinutes(10), 1024), new byte[1024]);

        assertThat(status).isEqualTo(200);
        assertThat(store.size(key)).isEqualTo(OptionalLong.of(1024));
    }

    @Test
    void anOversizedUploadIsRefusedByTheStore() throws Exception {
        String key = "uploads/" + UUID.randomUUID();

        int status = put(store.uploadUrl(key, Duration.ofMinutes(10), 1024), new byte[4 * 1024 * 1024]);

        assertThat(status).isEqualTo(403);
        assertThat(store.size(key)).isEmpty();
    }

    @Test
    void anUploadOfAnotherSizeIsRefusedByTheStore() throws Exception {
        String key = "uploads/" + UUID.randomUUID();

        assertThat(put(store.uploadUrl(key, Duration.ofMinutes(10), 1024), new byte[1025])).isEqualTo(403);
        assertThat(put(store.uploadUrl(key, Duration.ofMinutes(10), 1024), new byte[1023])).isEqualTo(403);
        assertThat(store.size(key)).isEmpty();
    }

    private static int put(String url, byte[] body) throws Exception {
        HttpResponse<Void> response = http.send(HttpRequest.newBuilder(URI.create(url))
                        .header("Content-Type", "image/png")
                        .PUT(HttpRequest.BodyPublishers.ofByteArray(body))
                        .build(),
                HttpResponse.BodyHandlers.discarding());
        return response.statusCode();
    }
}
