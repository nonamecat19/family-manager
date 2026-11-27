package com.example.notesjava.events;

import io.nats.client.Connection;
import io.nats.client.JetStreamApiException;
import io.nats.client.JetStreamManagement;
import io.nats.client.Nats;
import io.nats.client.Options;
import io.nats.client.api.RetentionPolicy;
import io.nats.client.api.StorageType;
import io.nats.client.api.StreamConfiguration;
import io.nats.client.impl.Headers;
import io.nats.client.impl.NatsMessage;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;

public class NatsPublisher implements AutoCloseable {

    private static final String MESSAGE_ID_HEADER = "Nats-Msg-Id";

    private final String url;
    private Connection connection;
    private boolean streamReady;

    public NatsPublisher(String url) {
        this.url = url;
    }

    public synchronized void publish(String subject, UUID id, byte[] payload)
            throws IOException, InterruptedException, JetStreamApiException {
        Connection open = connect();
        ensureStream(open);
        Headers headers = new Headers();
        headers.add(MESSAGE_ID_HEADER, id.toString());
        open.jetStream().publish(NatsMessage.builder().subject(subject).headers(headers).data(payload).build());
    }

    private Connection connect() throws IOException, InterruptedException {
        if (connection != null && connection.getStatus() == Connection.Status.CONNECTED) {
            return connection;
        }
        close();
        connection = Nats.connect(new Options.Builder()
                .server(url)
                .connectionName("notes")
                .connectionTimeout(Duration.ofSeconds(5))
                .noReconnect()
                .build());
        streamReady = false;
        return connection;
    }

    private void ensureStream(Connection open) throws IOException, JetStreamApiException {
        if (streamReady) {
            return;
        }
        StreamConfiguration stream = StreamConfiguration.builder()
                .name("NOTES")
                .subjects("notes.>")
                .retentionPolicy(RetentionPolicy.Limits)
                .maxAge(Duration.ofDays(30))
                .storageType(StorageType.File)
                .duplicateWindow(Duration.ofHours(2))
                .build();
        JetStreamManagement management = open.jetStreamManagement();
        if (management.getStreamNames().contains(stream.getName())) {
            management.updateStream(stream);
        } else {
            management.addStream(stream);
        }
        streamReady = true;
    }

    @Override
    public synchronized void close() {
        if (connection == null) {
            return;
        }
        try {
            connection.close();
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
        connection = null;
    }
}
