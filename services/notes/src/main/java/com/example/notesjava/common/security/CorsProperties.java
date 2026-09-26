package com.example.notesjava.common.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "notes.cors")
public record CorsProperties(String allowedOrigins) {
}
