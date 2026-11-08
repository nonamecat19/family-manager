package com.example.notesjava.note.rpc;

import com.example.notesjava.note.domain.Note;
import com.nnc.familymanager.notes.v1.NoteSort;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;

record NoteCursor(NoteSort sort, String value, long id) {

    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();

    static NoteSort normalize(NoteSort sort) {
        return switch (sort) {
            case NOTE_SORT_CREATED, NOTE_SORT_TITLE -> sort;
            default -> NoteSort.NOTE_SORT_UPDATED;
        };
    }

    static Sort orderBy(NoteSort sort) {
        return switch (normalize(sort)) {
            case NOTE_SORT_CREATED -> Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
            case NOTE_SORT_TITLE -> Sort.by(Sort.Order.asc("title"), Sort.Order.asc("id"));
            default -> Sort.by(Sort.Order.desc("updatedAt"), Sort.Order.desc("id"));
        };
    }

    static NoteCursor after(NoteSort sort, Note last) {
        NoteSort normalized = normalize(sort);
        String value = switch (normalized) {
            case NOTE_SORT_CREATED -> last.getCreatedAt().toString();
            case NOTE_SORT_TITLE -> last.getTitle();
            default -> last.getUpdatedAt().toString();
        };
        return new NoteCursor(normalized, value, last.getId());
    }

    String encode() {
        String raw = sort.getNumber() + ":" + id + ":"
                + ENCODER.encodeToString(value.getBytes(StandardCharsets.UTF_8));
        return ENCODER.encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    static NoteCursor decode(String token, NoteSort requested) {
        try {
            String raw = new String(DECODER.decode(token), StandardCharsets.UTF_8);
            String[] parts = raw.split(":", 3);
            if (parts.length != 3) {
                throw new IllegalArgumentException("malformed token");
            }
            NoteSort sort = NoteSort.forNumber(Integer.parseInt(parts[0]));
            if (sort == null || sort != normalize(requested)) {
                throw new IllegalArgumentException("token does not match the requested sort");
            }
            String value = new String(DECODER.decode(parts[2]), StandardCharsets.UTF_8);
            long id = Long.parseLong(parts[1]);
            if (sort != NoteSort.NOTE_SORT_TITLE) {
                Instant.parse(value);
            }
            return new NoteCursor(sort, value, id);
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("page_token is not valid", ex);
        }
    }

    Specification<Note> predicate() {
        return (root, query, builder) -> switch (sort) {
            case NOTE_SORT_TITLE -> builder.or(
                    builder.greaterThan(root.<String>get("title"), value),
                    builder.and(builder.equal(root.get("title"), value),
                            builder.greaterThan(root.<Long>get("id"), id)));
            default -> {
                String field = sort == NoteSort.NOTE_SORT_CREATED ? "createdAt" : "updatedAt";
                Instant at = Instant.parse(value);
                yield builder.or(
                        builder.lessThan(root.<Instant>get(field), at),
                        builder.and(builder.equal(root.get(field), at),
                                builder.lessThan(root.<Long>get("id"), id)));
            }
        };
    }
}
