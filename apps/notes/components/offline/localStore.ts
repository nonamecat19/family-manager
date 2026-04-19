import { File, Paths } from "expo-file-system";
import { openDatabaseAsync } from "expo-sqlite";

import { ownerFileKey } from "./identity.ts";
import { createNoteStore, type NoteStore } from "./noteStore.ts";
import { localPresence, type Presence } from "./presence.ts";
import type { LegacyQueueFiles } from "./session.ts";
import { sqliteBackend } from "./sqliteBackend.ts";

export const localNoteStore: NoteStore | null = createNoteStore(sqliteBackend(() => openDatabaseAsync("fm-notes.db")));

export const presence: Presence = localPresence();

const legacyFile = (ownerId: string) => new File(Paths.document, `capture-queue-${ownerFileKey(ownerId)}.json`);

export const legacyQueue: LegacyQueueFiles | undefined = {
  read: async (ownerId) => {
    const file = legacyFile(ownerId);
    return file.exists ? await file.text() : null;
  },
  remove: async (ownerId) => {
    const file = legacyFile(ownerId);
    if (file.exists) file.delete();
  },
};
