package com.example.notesjava.attachment;

import com.example.notesjava.image.StorageProperties;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AttachmentStoreTest {

    private static StorageProperties props(String provider, String publicUrl, boolean ssl) {
        return new StorageProperties(provider, "minio:9000", "key", "secret", ssl, "notes", publicUrl, "private-files");
    }

    @Test
    void linksAreSignedForTheAddressClientsCanReach() {
        assertThat(AttachmentStore.signingUrl(props("minio", "http://localhost:9000/", false)))
                .isEqualTo("http://localhost:9000");
        assertThat(AttachmentStore.signingUrl(props("minio", null, true))).isEqualTo("https://minio:9000");
        assertThat(AttachmentStore.signingUrl(props("r2", "", true))).isEqualTo("https://minio:9000");
    }

    @Test
    void anR2LinkCarriesItsExpiry() {
        String url = new AttachmentStore(props("r2", "", true)).downloadUrl(
                "k.png", "image/png", "inline", Duration.ofMinutes(5));

        assertThat(url).startsWith("https://minio:9000/private-files/k.png?")
                .contains("X-Amz-Expires=300")
                .contains("X-Amz-Signature=");
    }

    @Test
    void refusesAnUnknownProviderOrMissingCredentials() {
        assertThatThrownBy(() -> new AttachmentStore(props("s3", "", false)))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new AttachmentStore(
                new StorageProperties("minio", "minio:9000", "", "secret", false, "notes", "", "private-files")))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void refusesAnR2BucketThatIsServedPublicly() {
        assertThatThrownBy(() -> new AttachmentStore(props("r2", "https://images.example.test", true)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("private bucket");
    }

    @Test
    void attachmentsDefaultToABucketOfTheirOwn() {
        AttachmentStore store = new AttachmentStore(new StorageProperties(
                "r2", "minio:9000", "key", "secret", true, "notes", "", null));

        assertThat(store.downloadUrl("k.png", "image/png", "inline", Duration.ofMinutes(5)))
                .startsWith("https://minio:9000/notes-attachments/k.png?");
    }

    @Test
    void namesTypesAndSizesAreChecked() {
        assertThat(AttachmentRules.fileName(" a/b\\c\u0000.pdf ")).isEqualTo("abc.pdf");
        assertThat(AttachmentRules.type(" Application/PDF ")).isEqualTo("application/pdf");
        assertThat(AttachmentRules.disposition("application/pdf", "чек 1.pdf"))
                .isEqualTo("attachment; filename*=UTF-8\'\'%D1%87%D0%B5%D0%BA%201.pdf");
        assertThatThrownBy(() -> AttachmentRules.type("text/html")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> AttachmentRules.type("image/svg+xml")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> AttachmentRules.size(AttachmentRules.MAX_BYTES + 1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> AttachmentRules.fileName("///")).isInstanceOf(IllegalArgumentException.class);
    }
}
