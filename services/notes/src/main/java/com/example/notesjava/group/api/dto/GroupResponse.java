package com.example.notesjava.group.api.dto;

import com.example.notesjava.group.domain.Group;
import com.example.notesjava.group.domain.GroupColor;
import com.example.notesjava.share.service.NotebookAccess;
import java.time.Instant;

public record GroupResponse(
        Long id,
        String title,
        GroupColor color,
        Long version,
        Instant createdAt,
        Instant updatedAt,
        boolean canFile,
        boolean canManage
) {
    public static GroupResponse from(Group group) {
        return from(group, new NotebookAccess(true, true, true));
    }

    public static GroupResponse from(Group group, NotebookAccess grant) {
        return new GroupResponse(
                group.getId(),
                group.getTitle(),
                group.getColor(),
                group.getVersion(),
                group.getCreatedAt(),
                group.getUpdatedAt(),
                grant.canFile(),
                grant.canManage()
        );
    }
}
