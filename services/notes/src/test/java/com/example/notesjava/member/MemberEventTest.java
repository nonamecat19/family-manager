package com.example.notesjava.member;

import com.google.protobuf.InvalidProtocolBufferException;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MemberEventTest {

    private static final UUID FAMILY = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID USER = UUID.fromString("33333333-3333-3333-3333-333333333333");

    @Test
    void readsTheJoinedFields() throws InvalidProtocolBufferException {
        MemberEvent event = MemberEvent.parse(MemberPayloads.joined(FAMILY, USER, 7));

        assertThat(event.familyId()).isEqualTo(FAMILY.toString());
        assertThat(event.userId()).isEqualTo(USER.toString());
        assertThat(event.revision()).isEqualTo(7);
        assertThat(event.occurredAt()).isNotNull();
    }

    @Test
    void readsTheRemovedFieldsAndSkipsTheRemover() throws InvalidProtocolBufferException {
        Instant at = Instant.parse("2026-12-09T10:15:30.123456789Z");

        MemberEvent event = MemberEvent.parse(MemberPayloads.removed(FAMILY, USER, 9, at));

        assertThat(event.userId()).isEqualTo(USER.toString());
        assertThat(event.revision()).isEqualTo(9);
        assertThat(event.occurredAt()).isEqualTo(at);
    }

    @Test
    void anEmptyPayloadHasNoRevision() throws InvalidProtocolBufferException {
        assertThat(MemberEvent.parse(new byte[0]).revision()).isZero();
    }

    @Test
    void refusesATruncatedPayload() {
        byte[] whole = MemberPayloads.joined(FAMILY, USER, 7);
        byte[] cut = java.util.Arrays.copyOf(whole, 10);

        assertThatThrownBy(() -> MemberEvent.parse(cut)).isInstanceOf(InvalidProtocolBufferException.class);
    }
}
