package com.example.notesjava.member;

import io.nats.client.Connection;
import io.nats.client.ConsumerContext;
import io.nats.client.JetStreamApiException;
import io.nats.client.Message;
import io.nats.client.MessageConsumer;
import io.nats.client.Nats;
import io.nats.client.Options;
import io.nats.client.StreamContext;
import io.nats.client.api.AckPolicy;
import io.nats.client.api.ConsumerConfiguration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

public class MemberSubscriber implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(MemberSubscriber.class);

    private static final String STREAM = "FAMILY";
    private static final int MAX_DELIVER = 5;
    private static final int MAX_ACK_PENDING = 1000;
    private static final Duration FIRST_WAIT = Duration.ofSeconds(1);
    private static final Duration MAX_WAIT = Duration.ofSeconds(30);
    private static final List<Duration> REDELIVERY = List.of(
            Duration.ofSeconds(1), Duration.ofSeconds(5), Duration.ofSeconds(30), Duration.ofMinutes(2));

    private final String url;
    private final MemberProjection projection;
    private final List<MessageConsumer> consumers = new ArrayList<>();

    private volatile boolean running;
    private volatile boolean subscribed;
    private Thread worker;
    private Connection connection;

    public MemberSubscriber(String url, MemberProjection projection) {
        this.url = url;
        this.projection = projection;
    }

    @Override
    public synchronized void start() {
        if (running) {
            return;
        }
        running = true;
        worker = Thread.ofVirtual().name("notes-member-projection").start(this::run);
    }

    @Override
    public void stop() {
        Thread current;
        synchronized (this) {
            running = false;
            current = worker;
            worker = null;
        }
        if (current != null) {
            current.interrupt();
        }
        release();
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    public boolean isSubscribed() {
        return subscribed;
    }

    private void run() {
        Duration wait = FIRST_WAIT;
        while (running) {
            try {
                subscribe();
                return;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception ex) {
                release();
                log.warn("member projection not subscribed, retrying: {}", ex.getMessage());
            }
            try {
                Thread.sleep(wait);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            }
            wait = wait.multipliedBy(2).compareTo(MAX_WAIT) > 0 ? MAX_WAIT : wait.multipliedBy(2);
        }
    }

    private void subscribe() throws IOException, InterruptedException, JetStreamApiException {
        Connection open = Nats.connect(new Options.Builder()
                .server(url)
                .connectionName("notes-members")
                .connectionTimeout(Duration.ofSeconds(5))
                .maxReconnects(-1)
                .build());
        synchronized (this) {
            if (!running) {
                open.close();
                return;
            }
            connection = open;
        }
        StreamContext stream = open.getStreamContext(STREAM);
        consume(stream, MemberProjection.JOINED, "notes-members-joined");
        consume(stream, MemberProjection.REMOVED, "notes-members-removed");
        subscribed = true;
        log.info("member projection subscribed");
    }

    private void consume(StreamContext stream, String subject, String durable)
            throws IOException, JetStreamApiException {
        ConsumerContext consumer = stream.createOrUpdateConsumer(ConsumerConfiguration.builder()
                .durable(durable)
                .filterSubject(subject)
                .ackPolicy(AckPolicy.Explicit)
                .maxDeliver(MAX_DELIVER)
                .maxAckPending(MAX_ACK_PENDING)
                .build());
        MessageConsumer started = consumer.consume(this::dispatch);
        synchronized (this) {
            consumers.add(started);
        }
    }

    private void dispatch(Message message) {
        try {
            projection.handle(message.getSubject(), message.getData());
            message.ack();
        } catch (RuntimeException ex) {
            long delivered = message.isJetStream() ? message.metaData().deliveredCount() : 1;
            int step = (int) Math.max(0, Math.min(delivered - 1, REDELIVERY.size() - 1));
            log.warn("{} not projected (delivery {}): {}", message.getSubject(), delivered, ex.getMessage());
            message.nakWithDelay(REDELIVERY.get(step));
        }
    }

    private void release() {
        List<MessageConsumer> started;
        Connection open;
        synchronized (this) {
            started = List.copyOf(consumers);
            consumers.clear();
            open = connection;
            connection = null;
            subscribed = false;
        }
        for (MessageConsumer consumer : started) {
            try {
                consumer.close();
            } catch (Exception ex) {
                log.debug("closing member consumer: {}", ex.getMessage());
            }
        }
        if (open != null) {
            try {
                open.close();
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
        }
    }
}
