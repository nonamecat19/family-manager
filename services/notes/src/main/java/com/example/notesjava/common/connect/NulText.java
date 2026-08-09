package com.example.notesjava.common.connect;

import com.google.protobuf.Descriptors.FieldDescriptor;
import com.google.protobuf.Message;

import java.util.List;
import java.util.Map;

final class NulText {

    private NulText() {
    }

    static boolean in(Message message) {
        for (Map.Entry<FieldDescriptor, Object> field : message.getAllFields().entrySet()) {
            if (field.getKey().isRepeated()) {
                for (Object item : (List<?>) field.getValue()) {
                    if (holds(item)) {
                        return true;
                    }
                }
            } else if (holds(field.getValue())) {
                return true;
            }
        }
        return false;
    }

    private static boolean holds(Object value) {
        if (value instanceof String text) {
            return text.indexOf('\0') >= 0;
        }
        if (value instanceof Message nested) {
            return in(nested);
        }
        return false;
    }
}
