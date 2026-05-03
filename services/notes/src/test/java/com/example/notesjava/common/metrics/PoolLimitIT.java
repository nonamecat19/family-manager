package com.example.notesjava.common.metrics;

import com.example.notesjava.support.AbstractIntegrationTest;
import io.micrometer.core.instrument.MeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(properties = "NOTES_DB_MAX_CONNS=3")
class PoolLimitIT extends AbstractIntegrationTest {

    @Autowired
    private MeterRegistry registry;

    @Test
    void thePoolLimitIsConfigurable() {
        assertThat(registry.get("hikaricp.connections.max").gauge().value()).isEqualTo(3);
    }
}
