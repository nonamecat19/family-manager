package com.example.notesjava.common.error;

public class MissingFamilyException extends RuntimeException {

    private final String reason;

    public MissingFamilyException(String message) {
        this(message, null);
    }

    public MissingFamilyException(String message, String reason) {
        super(message);
        this.reason = reason;
    }

    public String reason() {
        return reason;
    }
}
