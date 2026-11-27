package com.example.notesjava.events;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

public class EventRelay {

    private static final Logger log = LoggerFactory.getLogger(EventRelay.class);

    private static final int BATCH = 50;

    private final NoteEvents events;
    private final NatsPublisher publisher;
    private final TransactionTemplate transaction;

    public EventRelay(NoteEvents events, NatsPublisher publisher, PlatformTransactionManager transactions) {
        this.events = events;
        this.publisher = publisher;
        this.transaction = new TransactionTemplate(transactions);
    }

    @Scheduled(initialDelayString = "${notes.events.interval:PT1S}",
            fixedDelayString = "${notes.events.interval:PT1S}")
    public void publishPending() {
        transaction.executeWithoutResult(status -> {
            List<NoteEvents.Pending> pending = events.claim(BATCH);
            for (NoteEvents.Pending event : pending) {
                try {
                    publisher.publish(event.subject(), event.id(), event.payload());
                    events.published(event.id());
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                    return;
                } catch (Exception ex) {
                    events.failed(event, ex.getMessage());
                    log.warn("publishing {} failed: {}", event.subject(), ex.getMessage());
                    return;
                }
            }
        });
    }
}
