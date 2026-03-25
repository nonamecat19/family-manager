package com.example.notesjava.common.metrics;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.data.repository.core.support.RepositoryMethodInvocationListener;

import java.util.Locale;
import java.util.concurrent.TimeUnit;

final class RepositoryMetricsListener implements RepositoryMethodInvocationListener {

    private final MeterRegistry registry;

    RepositoryMetricsListener(MeterRegistry registry) {
        this.registry = registry;
    }

    @Override
    public void afterInvocation(RepositoryMethodInvocation invocation) {
        Timer.builder("notes.repository.invocations")
                .description("Duration of notes repository invocations")
                .tag("repository", invocation.getRepositoryInterface().getSimpleName())
                .tag("operation", operation(invocation.getMethod().getName()))
                .tag("outcome", invocation.getResult().getState().name().toLowerCase(Locale.ROOT))
                .register(registry)
                .record(invocation.getDuration(TimeUnit.NANOSECONDS), TimeUnit.NANOSECONDS);
    }

    private String operation(String methodName) {
        if (methodName.startsWith("find") || methodName.startsWith("get") || methodName.startsWith("count")
                || methodName.startsWith("exists")) {
            return "read";
        }
        if (methodName.startsWith("save") || methodName.startsWith("insert") || methodName.startsWith("update")) {
            return "write";
        }
        if (methodName.startsWith("delete") || methodName.startsWith("remove")) {
            return "delete";
        }
        return "other";
    }
}
