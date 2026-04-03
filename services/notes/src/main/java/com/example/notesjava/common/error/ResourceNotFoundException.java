package com.example.notesjava.common.error;

public class ResourceNotFoundException extends RuntimeException {

    private final String reason;

    public ResourceNotFoundException(String resource, Object id) {
        super("%s %s not found".formatted(resource, id));
        this.reason = "Group".equals(resource) ? ErrorReasons.NOTEBOOK_NOT_FOUND : ErrorReasons.NOTE_NOT_FOUND;
    }

    public String reason() {
        return reason;
    }
}
