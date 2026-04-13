package com.example.notesjava.note.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableScheduling
public class NoteMaintenance {

    private static final Logger log = LoggerFactory.getLogger(NoteMaintenance.class);

    private final NoteTrash trash;

    private final NoteVersions versions;

    private final NoteDocuments documents;

    private final NoteChanges changes;

    public NoteMaintenance(NoteTrash trash, NoteVersions versions, NoteDocuments documents, NoteChanges changes) {
        this.trash = trash;
        this.versions = versions;
        this.documents = documents;
        this.changes = changes;
    }

    @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT24H")
    public void daily() {
        int purged = trash.purgeExpired();
        if (purged > 0) {
            log.info("purged {} notes from the trash", purged);
        }
        int pruned = versions.prune();
        if (pruned > 0) {
            log.info("pruned {} note versions", pruned);
        }
        int forgotten = documents.forgetOldOperations();
        if (forgotten > 0) {
            log.info("forgot {} applied note operations", forgotten);
        }
        int removals = changes.forgetOldRemovals();
        if (removals > 0) {
            log.info("forgot {} old removal records", removals);
        }
    }
}
