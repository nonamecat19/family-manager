package com.example.notesjava.group.service;

import com.example.notesjava.common.error.ResourceNotFoundException;
import com.example.notesjava.common.security.CallerContext;
import com.example.notesjava.group.api.dto.CreateGroupRequest;
import com.example.notesjava.group.api.dto.GroupResponse;
import com.example.notesjava.group.api.dto.UpdateGroupRequest;
import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.repository.GroupRepository;
import com.example.notesjava.note.repository.NoteRepository;
import com.example.notesjava.share.repository.AccessSpecifications;
import com.example.notesjava.share.service.AccessService;
import com.example.notesjava.share.service.NotebookAccess;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@Transactional(readOnly = true)
public class GroupService {

    private final GroupRepository groupRepository;
    private final NoteRepository noteRepository;
    private final CallerContext callerContext;
    private final AccessService access;

    public GroupService(GroupRepository groupRepository, NoteRepository noteRepository, CallerContext callerContext, AccessService access) {
        this.groupRepository = groupRepository;
        this.noteRepository = noteRepository;
        this.callerContext = callerContext;
        this.access = access;
    }

    public Page<GroupResponse> list(Pageable pageable) {
        UUID familyId = familyId();
        UUID userId = userId();
        return groupRepository.findAll(
                AccessSpecifications.visibleNotebooks(familyId, userId),
                pageable)
                .map(group -> GroupResponse.from(group, access.notebook(familyId, userId, group)));
    }

    public GroupResponse getById(Long id) {
        UUID familyId = familyId();
        UUID userId = userId();
        Group group = groupRepository.findByIdAndFamilyId(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Group", id));
        NotebookAccess grant = access.notebook(familyId, userId, group);
        if (!grant.visible()) {
            throw new ResourceNotFoundException("Group", id);
        }
        return GroupResponse.from(group, grant);
    }

    @Transactional
    public GroupResponse create(CreateGroupRequest request) {
        UUID familyId = familyId();
        UUID userId = userId();
        Group group = Group.builder()
                .familyId(familyId)
                .title(request.title())
                .color(request.color())
                .build();
        group.owner(userId);
        Group saved = groupRepository.save(group);
        NotebookAccess grant = access.notebook(familyId, userId, saved);
        return GroupResponse.from(saved, grant);
    }

    @Transactional
    public GroupResponse update(Long id, UpdateGroupRequest request) {
        UUID familyId = familyId();
        UUID userId = userId();
        Group group = groupRepository.findByIdAndFamilyId(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Group", id));
        NotebookAccess grant = access.notebook(familyId, userId, group);
        if (!grant.canManage()) {
            throw new ResourceNotFoundException("Group", id);
        }
        group.rename(request.title(), request.color());
        Group saved = groupRepository.saveAndFlush(group);
        NotebookAccess updatedGrant = access.notebook(familyId, userId, saved);
        return GroupResponse.from(saved, updatedGrant);
    }

    @Transactional
    public void delete(Long id) {
        UUID familyId = familyId();
        UUID userId = userId();
        Group group = groupRepository.findByIdAndFamilyId(id, familyId)
                .orElseThrow(() -> new ResourceNotFoundException("Group", id));
        NotebookAccess grant = access.notebook(familyId, userId, group);
        if (!grant.canManage()) {
            throw new ResourceNotFoundException("Group", id);
        }
        noteRepository.clearGroup(group.getId(), familyId);
        groupRepository.delete(group);
    }

    private UUID familyId() {
        return callerContext.requireFamilyId();
    }

    private UUID userId() {
        return UUID.fromString(callerContext.require().userId());
    }
}
