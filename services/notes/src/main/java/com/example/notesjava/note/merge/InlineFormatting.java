package com.example.notesjava.note.merge;

import com.nnc.familymanager.notes.v1.Formatting;
import com.nnc.familymanager.notes.v1.Mark;
import com.nnc.familymanager.notes.v1.MarkType;

import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

public final class InlineFormatting {

    private static final int MAX_MARKS = 500;
    private static final int MAX_URL_LENGTH = 2048;
    private static final Pattern ALLOWED_URL =
            Pattern.compile("(?i)(https?|mailto|tel):[^\\s\\p{Cc}\\p{Cf}]+");
    private static final Comparator<Mark> ORDER = Comparator.comparingInt(Mark::getStart)
            .thenComparingInt(Mark::getEnd)
            .thenComparingInt(Mark::getTypeValue)
            .thenComparing(Mark::getUrl);

    private InlineFormatting() {
    }

    public static Formatting clean(String text, Formatting formatting) {
        List<Mark> marks = formatting.getMarksList().stream()
                .map(mark -> clipped(text, mark))
                .filter(mark -> mark.getStart() < mark.getEnd() && allowed(mark))
                .sorted(ORDER)
                .distinct()
                .limit(MAX_MARKS)
                .toList();
        return Formatting.newBuilder().addAllMarks(marks).build();
    }

    private static Mark clipped(String text, Mark mark) {
        int start = Math.clamp(mark.getStart(), 0, text.length());
        int end = Math.clamp(mark.getEnd(), 0, text.length());
        if (insidePair(text, start)) {
            start--;
        }
        if (insidePair(text, end)) {
            end++;
        }
        Mark.Builder clipped = mark.toBuilder().setStart(start).setEnd(end);
        if (mark.getType() != MarkType.MARK_TYPE_LINK) {
            clipped.clearUrl();
        }
        return clipped.build();
    }

    private static boolean insidePair(String text, int offset) {
        return offset > 0 && offset < text.length()
                && Character.isSurrogatePair(text.charAt(offset - 1), text.charAt(offset));
    }

    private static boolean allowed(Mark mark) {
        return switch (mark.getType()) {
            case MARK_TYPE_BOLD, MARK_TYPE_ITALIC, MARK_TYPE_STRIKETHROUGH, MARK_TYPE_CODE -> true;
            case MARK_TYPE_LINK -> mark.getUrl().length() <= MAX_URL_LENGTH
                    && ALLOWED_URL.matcher(mark.getUrl()).matches();
            default -> false;
        };
    }
}
