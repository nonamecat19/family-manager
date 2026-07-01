package com.example.notesjava.member;

import com.google.protobuf.InvalidProtocolBufferException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class MemberProjection {

    public static final String JOINED = "family.member.joined";
    public static final String REMOVED = "family.member.removed";

    private static final Logger log = LoggerFactory.getLogger(MemberProjection.class);

    private final MemberRevisions revisions;

    public MemberProjection(MemberRevisions revisions) {
        this.revisions = revisions;
    }

    public void handle(String subject, byte[] payload) {
        boolean joined = JOINED.equals(subject);
        if (!joined && !REMOVED.equals(subject)) {
            return;
        }
        MemberEvent event;
        try {
            event = MemberEvent.parse(payload);
        } catch (InvalidProtocolBufferException ex) {
            log.error("{}: bad payload: {}", subject, ex.getMessage());
            return;
        }
        UUID familyId;
        UUID userId;
        try {
            familyId = UUID.fromString(event.familyId());
            userId = UUID.fromString(event.userId());
        } catch (IllegalArgumentException ex) {
            log.error("{}: ids are not uuids", subject);
            return;
        }
        if (event.revision() <= 0) {
            log.error("{}: revision is not positive: {}", subject, event.revision());
            return;
        }
        if (joined) {
            revisions.joined(familyId, userId, event.revision());
        } else {
            revisions.removed(familyId, userId, event.revision(), event.occurredAt());
        }
    }
}
