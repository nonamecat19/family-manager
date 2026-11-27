package com.example.notesjava.events;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;

@Configuration
@ConditionalOnExpression("'${notes.events.nats-url:}'.trim() != ''")
public class EventsConfig {

    @Bean
    NatsPublisher natsPublisher(@Value("${notes.events.nats-url}") String url) {
        return new NatsPublisher(url.trim());
    }

    @Bean
    EventRelay eventRelay(NoteEvents events, NatsPublisher publisher, PlatformTransactionManager transactions) {
        return new EventRelay(events, publisher, transactions);
    }
}
