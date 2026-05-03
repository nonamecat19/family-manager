package com.example.notesjava.common.logging;

import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import org.slf4j.event.KeyValuePair;
import org.springframework.boot.json.JsonWriter;
import org.springframework.boot.logging.structured.StructuredLogFormatter;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class JsonLogFormat implements StructuredLogFormatter<ILoggingEvent> {

    private static final Map<String, String> RENAMED = Map.of("traceId", "trace_id", "spanId", "span_id");

    private final JsonWriter<Map<String, Object>> writer = JsonWriter.<Map<String, Object>>standard()
            .withNewLineAtEnd();

    @Override
    public String format(ILoggingEvent event) {
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("time", event.getInstant().toString());
        line.put("level", event.getLevel().toString());
        line.put("msg", event.getFormattedMessage());
        line.put("service", "notes");
        line.put("logger", event.getLoggerName());
        event.getMDCPropertyMap().forEach((key, value) -> line.putIfAbsent(RENAMED.getOrDefault(key, key), value));
        List<KeyValuePair> pairs = event.getKeyValuePairs();
        if (pairs != null) {
            pairs.forEach(pair -> line.putIfAbsent(pair.key, String.valueOf(pair.value)));
        }
        IThrowableProxy thrown = event.getThrowableProxy();
        if (thrown != null) {
            line.put("error", thrown.getClassName() + ": " + thrown.getMessage());
            line.put("stack_trace", ThrowableProxyUtil.asString(thrown));
        }
        return writer.writeToString(line);
    }
}
