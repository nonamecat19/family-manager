package com.example.notesjava.group.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HomeNotebookTest {

    @Test
    void theRequestWinsOverTheClaim() {
        assertThat(HomeNotebook.locale("uk", "en")).isEqualTo("en");
        assertThat(HomeNotebook.locale("en-GB", "uk")).isEqualTo("uk");
        assertThat(HomeNotebook.locale(null, "en-US")).isEqualTo("en");
        assertThat(HomeNotebook.locale("de", "en_GB")).isEqualTo("en");
    }

    @Test
    void anEmptyOrUnknownRequestFallsBackToTheClaim() {
        assertThat(HomeNotebook.locale("en", "")).isEqualTo("en");
        assertThat(HomeNotebook.locale("en", null)).isEqualTo("en");
        assertThat(HomeNotebook.locale("en", "fr")).isEqualTo("en");
    }

    @Test
    void nothingKnownFallsBackToUkrainian() {
        assertThat(HomeNotebook.locale(null, null)).isEqualTo("uk");
        assertThat(HomeNotebook.locale("", "fr")).isEqualTo("uk");
    }

    @Test
    void theNameFollowsTheLocale() {
        assertThat(HomeNotebook.name("en")).isEqualTo("Home");
        assertThat(HomeNotebook.name("uk")).isEqualTo("Дім");
    }
}
