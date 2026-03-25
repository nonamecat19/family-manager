package com.example.notesjava.common.metrics;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.data.repository.core.support.RepositoryMethodInvocationListener;

import java.lang.reflect.Method;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class RepositoryMetricsListenerTest {

    @Test
    void recordsDurationWithOnlyBoundedRepositoryOperationAndOutcomeLabels() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RepositoryMetricsListener listener = new RepositoryMetricsListener(registry);
        Method method = RepositoryApi.class.getMethod("findByFamilyId", String.class);
        var result = new RepositoryMethodInvocationListener.RepositoryMethodInvocationResult() {
            @Override
            public State getState() {
                return State.SUCCESS;
            }

            @Override
            public Throwable getError() {
                return null;
            }
        };

        listener.afterInvocation(new RepositoryMethodInvocationListener.RepositoryMethodInvocation(
                RepositoryApi.class, method, result, TimeUnit.MILLISECONDS.toNanos(7)));

        var timer = registry.get("notes.repository.invocations").timer();
        assertThat(timer.count()).isEqualTo(1);
        assertThat(timer.totalTime(TimeUnit.MILLISECONDS)).isEqualTo(7);
        assertThat(timer.getId().getTag("repository")).isEqualTo("RepositoryApi");
        assertThat(timer.getId().getTag("operation")).isEqualTo("read");
        assertThat(timer.getId().getTag("outcome")).isEqualTo("success");
        assertThat(timer.getId().getTags()).hasSize(3);
    }

    interface RepositoryApi {
        void findByFamilyId(String familyId);
    }
}
