package com.example.notesjava.note.rpc;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;

record ChangeCursor(UUID familyId, UUID userId, long after, long caughtUp, Instant caughtUpAt) {

    static ChangeCursor start(UUID familyId, UUID userId, long latest, Instant now) {
        return new ChangeCursor(familyId, userId, 0, latest, now);
    }

    String encode() {
        String raw = String.join("|", familyId.toString(), userId.toString(), Long.toString(after),
                Long.toString(caughtUp), Long.toString(caughtUpAt.getEpochSecond()));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    static ChangeCursor decode(String token) {
        String[] parts = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8).split("\\|", -1);
        if (parts.length != 5) {
            throw new IllegalArgumentException("not a change cursor");
        }
        return new ChangeCursor(UUID.fromString(parts[0]), UUID.fromString(parts[1]), Long.parseLong(parts[2]),
                Long.parseLong(parts[3]), Instant.ofEpochSecond(Long.parseLong(parts[4])));
    }
}
