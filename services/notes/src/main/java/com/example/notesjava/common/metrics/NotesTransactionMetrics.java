package com.example.notesjava.common.metrics;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.transaction.TransactionExecution;
import org.springframework.transaction.TransactionExecutionListener;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

final class NotesTransactionMetrics implements TransactionExecutionListener {

    private final MeterRegistry registry;
    private final Map<TransactionExecution, Long> startedAt = new ConcurrentHashMap<>();

    NotesTransactionMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    @Override
    public void beforeBegin(TransactionExecution transaction) {
        startedAt.put(transaction, System.nanoTime());
    }

    @Override
    public void afterBegin(TransactionExecution transaction, Throwable beginFailure) {
        if (beginFailure != null) {
            record(transaction, "error");
        }
    }

    @Override
    public void afterCommit(TransactionExecution transaction, Throwable commitFailure) {
        record(transaction, commitFailure == null ? "success" : "error");
    }

    @Override
    public void afterRollback(TransactionExecution transaction, Throwable rollbackFailure) {
        record(transaction, rollbackFailure == null ? "rollback" : "error");
    }

    private void record(TransactionExecution transaction, String outcome) {
        Long start = startedAt.remove(transaction);
        if (start == null) {
            return;
        }
        Timer.builder("notes.transaction.duration")
                .description("Duration of notes database transactions")
                .tag("outcome", outcome.toLowerCase(Locale.ROOT))
                .register(registry)
                .record(System.nanoTime() - start, java.util.concurrent.TimeUnit.NANOSECONDS);
    }
}
