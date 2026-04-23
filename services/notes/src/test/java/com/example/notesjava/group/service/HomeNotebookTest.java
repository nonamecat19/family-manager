package com.example.notesjava.group.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HomeNotebookTest {

    @Test
    void theClaimWinsWhenItIsKnown() {
        assertThat(HomeNotebook.locale("uk", "en")).isEqualTo("uk");
        assertThat(HomeNotebook.locale("en-GB", "uk")).isEqualTo("en");
    }

    @Test
    void theRequestIsUsedWithoutAKnownClaim() {
        assertThat(HomeNotebook.locale(null, "en-US")).isEqualTo("en");
        assertThat(HomeNotebook.locale("", "en")).isEqualTo("en");
        assertThat(HomeNotebook.locale("de", "en_GB")).isEqualTo("en");
    }

    @Test
    void anythingElseFallsBackToUkrainian() {
        assertThat(HomeNotebook.locale(null, null)).isEqualTo("uk");
        assertThat(HomeNotebook.locale("", "fr")).isEqualTo("uk");
    }

    @Test
    void theNameFollowsTheLocale() {
        assertThat(HomeNotebook.name("en")).isEqualTo("Home");
        assertThat(HomeNotebook.name("uk")).isEqualTo("Дім");
    }
}
