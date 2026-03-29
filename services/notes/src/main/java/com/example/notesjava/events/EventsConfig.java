package com.example.notesjava.events;

import com.example.notesjava.member.MemberProjection;
import com.example.notesjava.member.MemberSubscriber;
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
    MemberSubscriber memberSubscriber(@Value("${notes.events.nats-url}") String url, MemberProjection projection) {
        return new MemberSubscriber(url.trim(), projection);
    }

    @Bean
    EventRelay eventRelay(NoteEvents events, NatsPublisher publisher, PlatformTransactionManager transactions) {
        return new EventRelay(events, publisher, transactions);
    }
}
