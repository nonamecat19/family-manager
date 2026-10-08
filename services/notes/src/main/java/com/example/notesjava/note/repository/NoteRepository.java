package com.example.notesjava.note.repository;

import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.domain.NoteStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface NoteRepository extends JpaRepository<Note, Long>, JpaSpecificationExecutor<Note> {

    @EntityGraph(attributePaths = {"parent", "group"})
    @Query("""
            SELECT n FROM Note n
            WHERE n.familyId = :familyId
              AND (:groupId IS NULL OR n.group.id = :groupId)
              AND (:status IS NULL OR n.status = :status)
            """)
    Page<Note> search(@Param("familyId") UUID familyId,
                      @Param("groupId") Long groupId,
                      @Param("status") NoteStatus status,
                      Pageable pageable);

    @EntityGraph(attributePaths = {"parent", "group"})
    Optional<Note> findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(Long id, UUID familyId);

    Optional<Note> findByIdAndFamilyId(Long id, UUID familyId);

    Optional<Note> findByIdAndFamilyIdAndDeletedAtIsNull(Long id, UUID familyId);

    List<Note> findByFamilyIdAndGroup_IdAndOwnerUserIdAndDeletedAtIsNull(UUID familyId, Long groupId, UUID ownerUserId);

    Optional<Note> findByFamilyIdAndOwnerUserIdAndClientId(UUID familyId, UUID ownerUserId, String clientId);

    @Query(value = "SELECT count(*) FROM (SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))) AS locked",
            nativeQuery = true)
    long lockCreation(@Param("key") String key);

    @Query(value = "SELECT id FROM notes WHERE id = :id AND family_id = :familyId FOR UPDATE", nativeQuery = true)
    Optional<Long> lockForWrite(@Param("id") Long id, @Param("familyId") UUID familyId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Note n SET n.group = NULL WHERE n.group.id = :groupId AND n.familyId = :familyId")
    int clearGroup(@Param("groupId") Long groupId, @Param("familyId") UUID familyId);
}
