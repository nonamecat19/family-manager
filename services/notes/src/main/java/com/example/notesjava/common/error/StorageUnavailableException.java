package com.example.notesjava.common.error;

public class StorageUnavailableException extends IllegalStateException {

    public StorageUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
