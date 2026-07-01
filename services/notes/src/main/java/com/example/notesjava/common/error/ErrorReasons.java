package com.example.notesjava.common.error;

import java.util.Map;

public final class ErrorReasons {

    public static final String NO_FAMILY = "no_family";
    public static final String MEMBERSHIP_STALE = "membership_stale";
    public static final String MEMBER_NOT_IN_FAMILY = "member_not_in_family";
    public static final String NOTE_NOT_FOUND = "note_not_found";
    public static final String NOTEBOOK_NOT_FOUND = "notebook_not_found";
    public static final String NOTE_VERSION_NOT_FOUND = "note_version_not_found";
    public static final String SHARE_NOT_FOUND = "share_not_found";
    public static final String COMMENT_NOT_FOUND = "comment_not_found";
    public static final String VIEW_ONLY = "view_only";
    public static final String OWNER_REQUIRED = "owner_required";
    public static final String ALREADY_OWNER = "already_owner";
    public static final String NAME_REQUIRED = "name_required";
    public static final String TITLE_REQUIRED = "title_required";
    public static final String COMMENT_REQUIRED = "comment_required";
    public static final String QUERY_REQUIRED = "query_required";
    public static final String TEXT_TOO_LONG = "text_too_long";
    public static final String NOTE_CHANGED = "note_changed";
    public static final String NOTE_NOT_TRASHED = "note_not_trashed";
    public static final String IMAGE_REQUIRED = "image_required";
    public static final String IMAGE_TOO_LARGE = "image_too_large";
    public static final String UNSUPPORTED_IMAGE_TYPE = "unsupported_image_type";
    public static final String IMAGE_STORAGE_UNAVAILABLE = "image_storage_unavailable";

    private ErrorReasons() {
    }

    public static Map<String, String> tooLong(String field, int max) {
        return Map.of("field", field, "max", Integer.toString(max));
    }
}
