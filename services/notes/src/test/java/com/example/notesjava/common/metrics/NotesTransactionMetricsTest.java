package com.example.notesjava.common.metrics;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.TransactionExecution;

import static org.assertj.core.api.Assertions.assertThat;

class NotesTransactionMetricsTest {

    @Test
    void recordsCommitOutcomeWithoutTransactionNamesOrIdentifiers() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        NotesTransactionMetrics metrics = new NotesTransactionMetrics(registry);
        TransactionExecution transaction = new TransactionExecution() {
            @Override
            public String getTransactionName() {
                return "com.example.notesjava.NoteService.updatePrivateNoteWithPotentiallySensitiveId";
            }
        };

        metrics.beforeBegin(transaction);
        metrics.afterCommit(transaction, null);

        var timer = registry.get("notes.transaction.duration").timer();
        assertThat(timer.count()).isEqualTo(1);
        assertThat(timer.getId().getTag("outcome")).isEqualTo("success");
        assertThat(timer.getId().getTags()).hasSize(1);
        assertThat(registry.getMeters().stream().map(meter -> meter.getId().getTags()).toList())
                .allSatisfy(tags -> assertThat(tags).noneMatch(tag -> tag.getKey().contains("family")
                        || tag.getKey().contains("user") || tag.getKey().contains("sql")
                        || tag.getKey().contains("url") || tag.getValue().contains("Sensitive")));
    }
}
