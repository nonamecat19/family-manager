package com.example.notesjava.common.security;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CorsAllowlistTest {

    @ParameterizedTest
    @ValueSource(strings = {"", "  ", ",", " , "})
    void blankConfigurationAllowsNothing(String raw) {
        assertThat(CorsAllowlist.parse(raw).isEmpty()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "https://app.example.com",
            "tauri://localhost",
            "http://tauri.localhost",
            "http://localhost:8081",
            "http://[::1]:3000"})
    void anOriginIsAccepted(String raw) {
        assertThat(CorsAllowlist.parse(raw).isEmpty()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "*",
            "null",
            "https://*.example.com",
            "app.example.com",
            "https://app.example.com/",
            "https://app.example.com/path",
            "https://user@app.example.com",
            "https://APP.example.com",
            "https://app.example.com:443",
            "http://app.example.com:80",
            "https://app.example.com:",
            "https://app.example.com:70000",
            "ftp://app.example.com",
            "https://app.example.com,*"})
    void anythingElseStopsTheService(String raw) {
        assertThatThrownBy(() -> CorsAllowlist.parse(raw)).isInstanceOf(IllegalArgumentException.class);
    }
}
