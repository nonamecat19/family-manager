package com.example.notesjava.common.metrics;

import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.repository.core.support.RepositoryFactoryBeanSupport;
import org.springframework.transaction.ConfigurableTransactionManager;

@Configuration
public class NotesMetricsConfiguration {

    @Bean
    NotesTransactionMetrics notesTransactionMetrics(MeterRegistry registry) {
        return new NotesTransactionMetrics(registry);
    }

    @Bean
    static BeanPostProcessor notesMetricsInstaller(ObjectProvider<NotesTransactionMetrics> transactionMetrics,
            ObjectProvider<MeterRegistry> registries) {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessBeforeInitialization(Object bean, String beanName) {
                if (bean instanceof RepositoryFactoryBeanSupport<?, ?, ?> repositoryFactoryBean) {
                    repositoryFactoryBean.addRepositoryFactoryCustomizer(
                            factory -> factory.addInvocationListener(new RepositoryMetricsListener(registries.getObject())));
                }
                if (bean instanceof ConfigurableTransactionManager manager) {
                    manager.addListener(transactionMetrics.getObject());
                }
                return bean;
            }
        };
    }
}
