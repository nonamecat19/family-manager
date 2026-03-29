package com.example.notesjava.member;

import com.google.protobuf.CodedOutputStream;
import com.google.protobuf.Timestamp;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.UUID;

public final class MemberPayloads {

    private MemberPayloads() {
    }

    public static byte[] joined(UUID familyId, UUID userId, long revision) {
        return encode(familyId, userId, revision, revision, Instant.now(), true);
    }

    public static byte[] removed(UUID familyId, UUID userId, long revision) {
        return removed(familyId, userId, revision, Instant.now());
    }

    public static byte[] removed(UUID familyId, UUID userId, long revision, Instant occurredAt) {
        return encode(familyId, userId, revision, revision - 1, occurredAt, false);
    }

    private static byte[] encode(UUID familyId, UUID userId, long revision, long generation, Instant occurredAt,
                                 boolean joined) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        CodedOutputStream out = CodedOutputStream.newInstance(bytes);
        try {
            out.writeString(1, familyId.toString());
            out.writeString(2, userId.toString());
            if (joined) {
                out.writeEnum(3, 2);
            } else {
                out.writeString(3, UUID.randomUUID().toString());
            }
            out.writeMessage(4, Timestamp.newBuilder()
                    .setSeconds(occurredAt.getEpochSecond()).setNanos(occurredAt.getNano()).build());
            out.writeInt64(5, revision);
            out.writeInt64(6, generation);
            out.flush();
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
        return bytes.toByteArray();
    }
}
