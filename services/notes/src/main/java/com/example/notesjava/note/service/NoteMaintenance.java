package com.example.notesjava.note.service;

import com.example.notesjava.attachment.Attachments;
import com.example.notesjava.events.NoteEvents;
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

    private final Attachments attachments;

    private final NoteEvents events;

    public NoteMaintenance(NoteTrash trash, NoteVersions versions, NoteDocuments documents, NoteChanges changes,
                           Attachments attachments, NoteEvents events) {
        this.trash = trash;
        this.versions = versions;
        this.documents = documents;
        this.changes = changes;
        this.attachments = attachments;
        this.events = events;
    }

    @Scheduled(initialDelayString = "PT2M", fixedDelayString = "PT1H")
    public void hourly() {
        int removed = attachments.cleanUp();
        if (removed > 0) {
            log.info("removed {} purged or unfinished attachments", removed);
        }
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
        int delivered = events.prune();
        if (delivered > 0) {
            log.info("pruned {} outbox events", delivered);
        }
    }
}
