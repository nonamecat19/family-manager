package com.example.notesjava.note.service;

import com.example.notesjava.common.error.InvalidRequestException;
import com.example.notesjava.common.error.ResourceNotFoundException;
import com.example.notesjava.common.security.CallerContext;
import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.repository.GroupRepository;
import com.example.notesjava.note.api.dto.CreateNoteRequest;
import com.example.notesjava.note.api.dto.NoteResponse;
import com.example.notesjava.note.api.dto.UpdateNoteRequest;
import com.example.notesjava.note.domain.Note;
import com.example.notesjava.note.domain.NoteStatus;
import com.example.notesjava.note.merge.NoteDocument;
import com.example.notesjava.note.merge.NoteMerge;
import com.example.notesjava.note.repository.NoteRepository;
import com.example.notesjava.note.rpc.BlockCodec;
import com.example.notesjava.share.repository.AccessSpecifications;
import com.example.notesjava.share.service.AccessService;
import com.example.notesjava.share.service.NoteAccess;
import com.nnc.familymanager.notes.v1.Block;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
@Transactional(readOnly = true)
public class NoteService {

    private final NoteRepository noteRepository;
    private final GroupRepository groupRepository;
    private final CallerContext callerContext;
    private final AccessService access;
    private final NoteVersions versions;
    private final NoteDocuments documents;

    public NoteService(NoteRepository noteRepository, GroupRepository groupRepository, CallerContext callerContext, AccessService access, NoteVersions versions,
                       NoteDocuments documents) {
        this.noteRepository = noteRepository;
        this.groupRepository = groupRepository;
        this.callerContext = callerContext;
        this.access = access;
        this.versions = versions;
        this.documents = documents;
    }

    public Page<NoteResponse> list(Long groupId, NoteStatus status, Pageable pageable) {
        UUID familyId = familyId();
        UUID userId = userId();
        return noteRepository.findAll(
                AccessSpecifications.visibleNotes(familyId, userId)
                        .and(filter(familyId, groupId, status)),
                pageable)
                .map(note -> NoteResponse.from(note, access.note(familyId, userId, note)));
    }

    public NoteResponse getById(Long id) {
        UUID familyId = familyId();
        UUID userId = userId();
        Note note = noteRepository.findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Note", id));
        NoteAccess grant = access.note(familyId, userId, note);
        if (!grant.visible()) {
            throw new ResourceNotFoundException("Note", id);
        }
        return NoteResponse.from(note, grant);
    }

    @Transactional
    public NoteResponse create(CreateNoteRequest request) {
        UUID familyId = familyId();
        UUID userId = userId();
        Note note = Note.builder()
                .familyId(familyId)
                .title(request.title())
                .content(request.content())
                .status(request.status())
                .priority(request.priority())
                .parent(resolveParent(familyId, request.parentId(), null))
                .group(resolveGroup(familyId, userId, request.groupId()))
                .build();
        note.owner(userId);
        Note saved = noteRepository.save(note);
        NoteAccess grant = access.note(familyId, userId, saved);
        return NoteResponse.from(saved, grant);
    }

    @Transactional
    public NoteResponse update(Long id, UpdateNoteRequest request) {
        UUID familyId = familyId();
        UUID userId = userId();
        noteRepository.lockForWrite(id, familyId);
        Note note = noteRepository.findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Note", id));
        NoteAccess grant = access.note(familyId, userId, note);
        if (!grant.canEdit()) {
            throw new ResourceNotFoundException("Note", id);
        }
        Long currentGroupId = note.getGroup() == null ? null : note.getGroup().getId();
        if (!Objects.equals(currentGroupId, request.groupId()) && !grant.canManage()) {
            throw new ResourceNotFoundException("Note", id);
        }
        String content = request.content() == null ? note.getContent() : request.content();
        boolean rewritten = !Objects.equals(note.getContent(), content);
        if (rewritten || !note.getTitle().equals(request.title())) {
            versions.beforeReplace(note, userId);
            note.editedBy(userId);
            NoteDocument document = documents.load(note);
            List<Block> blocks = rewritten
                    ? BlockCodec.rewrite(document.blocks(), content)
                    : document.blocks();
            NoteMerge.replace(document, request.title(), blocks, false, NoteDocuments.IDS);
            documents.save(note, document);
        }
        note.edit(request.title(), content, request.status(), request.priority());
        Long currentParentId = note.getParent() == null ? null : note.getParent().getId();
        if (!Objects.equals(currentParentId, request.parentId())) {
            note.reparent(resolveParent(familyId, request.parentId(), id));
        }
        note.moveTo(resolveGroup(familyId, userId, request.groupId()));
        Note saved = noteRepository.saveAndFlush(note);
        NoteAccess updatedGrant = access.note(familyId, userId, saved);
        return NoteResponse.from(saved, updatedGrant);
    }

    @Transactional
    public void delete(Long id) {
        UUID familyId = familyId();
        UUID userId = userId();
        noteRepository.lockForWrite(id, familyId);
        Note note = noteRepository.findWithRelationsByIdAndFamilyIdAndDeletedAtIsNull(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Note", id));
        NoteAccess grant = access.note(familyId, userId, note);
        if (!grant.canManage()) {
            throw new ResourceNotFoundException("Note", id);
        }
        note.trash(Instant.now());
    }

    private UUID familyId() {
        return callerContext.requireFamilyId();
    }

    private UUID userId() {
        return UUID.fromString(callerContext.require().userId());
    }

    private static org.springframework.data.jpa.domain.Specification<Note> filter(
            UUID familyId, Long groupId, NoteStatus status) {
        return (root, query, builder) -> {
            java.util.List<jakarta.persistence.criteria.Predicate> predicates = new java.util.ArrayList<>();
            predicates.add(builder.equal(root.get("familyId"), familyId));

            if (groupId != null) {
                predicates.add(builder.equal(root.get("group").get("id"), groupId));
            }
            if (status != null) {
                predicates.add(builder.equal(root.get("status"), status));
            }
            return builder.and(predicates.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }

    Note resolveParent(UUID familyId, Long parentId, Long selfId) {
        if (parentId == null) {
            return null;
        }
        if (parentId.equals(selfId)) {
            throw new InvalidRequestException("A note cannot be its own parent.");
        }
        Note parent = noteRepository.findByIdAndFamilyIdAndDeletedAtIsNull(parentId, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Note", parentId));
        if (selfId != null && isDescendantOf(parent, selfId)) {
            throw new InvalidRequestException(
                    "Note " + parentId + " is a descendant of note " + selfId + "; that would make a cycle.");
        }
        return parent;
    }

    private boolean isDescendantOf(Note node, Long ancestorId) {
        for (Note current = node; current != null; current = current.getParent()) {
            if (ancestorId.equals(current.getId())) {
                return true;
            }
        }
        return false;
    }

    private Group resolveGroup(UUID familyId, UUID userId, Long groupId) {
        if (groupId == null) {
            return null;
        }
        Group group = groupRepository.findByIdAndFamilyId(groupId, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Group", groupId));
        if (!access.notebook(familyId, userId, group).canFile()) {
            throw new ResourceNotFoundException("Group", groupId);
        }
        return group;
    }
}
