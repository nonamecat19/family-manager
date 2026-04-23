package com.example.notesjava.attachment;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public final class AttachmentRules {

    public static final int MAX_BYTES = 25 << 20;

    public static final int HEADER_BYTES = 12;

    private static final int MAX_NAME_CODE_POINTS = 255;

    private static final Pattern CLIENT_UPLOAD_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    private static final Set<String> TYPES = Set.of(
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
            "image/heic",
            "image/heif",
            "application/pdf",
            "text/plain",
            "text/csv",
            "audio/mpeg",
            "audio/mp4",
            "video/mp4",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "application/vnd.oasis.opendocument.text",
            "application/vnd.oasis.opendocument.spreadsheet");

    private static final Set<String> SHOWN_INLINE = Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

    private AttachmentRules() {
    }

    public static String type(String contentType) {
        String type = contentType.trim().toLowerCase(Locale.ROOT);
        if (!TYPES.contains(type)) {
            throw new IllegalArgumentException("unsupported content_type \"" + type + "\"");
        }
        return type;
    }

    public static String clientUploadId(String requested) {
        if (requested.isEmpty()) {
            return "";
        }
        if (!CLIENT_UPLOAD_ID.matcher(requested).matches()) {
            throw new IllegalArgumentException("client_upload_id holds 1 to 64 letters, digits, '-' or '_'");
        }
        return requested;
    }

    public static int size(int bytes) {
        if (bytes <= 0 || bytes > MAX_BYTES) {
            throw new IllegalArgumentException("size_bytes must be between 1 and " + MAX_BYTES);
        }
        return bytes;
    }

    public static String fileName(String requested) {
        String name = requested.replaceAll("[\\p{Cc}\\p{Cf}/\\\\]", "").trim();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > MAX_NAME_CODE_POINTS) {
            throw new IllegalArgumentException("file_name holds 1 to " + MAX_NAME_CODE_POINTS + " characters");
        }
        return name;
    }

    public static boolean looksLike(String type, byte[] header) {
        return switch (type) {
            case "image/jpeg" -> at(header, 0, (byte) 0xFF, (byte) 0xD8, (byte) 0xFF);
            case "image/png" -> at(header, 0, (byte) 0x89, (byte) 'P', (byte) 'N', (byte) 'G');
            case "image/gif" -> at(header, 0, (byte) 'G', (byte) 'I', (byte) 'F', (byte) '8');
            case "image/webp" -> at(header, 8, (byte) 'W', (byte) 'E', (byte) 'B', (byte) 'P');
            case "application/pdf" -> at(header, 0, (byte) '%', (byte) 'P', (byte) 'D', (byte) 'F');
            default -> true;
        };
    }

    public static String disposition(String type, String fileName) {
        String kind = SHOWN_INLINE.contains(type) ? "inline" : "attachment";
        return kind + "; filename*=UTF-8''"
                + URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static boolean at(byte[] header, int offset, byte... expected) {
        return header.length >= offset + expected.length
                && Arrays.equals(header, offset, offset + expected.length, expected, 0, expected.length);
    }
}
