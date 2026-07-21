package com.example.notesjava.note.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.UUID;

@Entity
@Table(name = "note_stars")
@IdClass(NoteStar.Key.class)
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class NoteStar {

    @Id
    @Column(name = "note_id")
    private Long noteId;

    @Id
    @Column(name = "user_id")
    private UUID userId;

    public record Key(Long noteId, UUID userId) implements Serializable {
    }
}
