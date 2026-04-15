import { openDatabaseAsync } from "expo-sqlite";

import { createNoteStore, type NoteStore } from "./noteStore.ts";
import { sqliteBackend } from "./sqliteBackend.ts";

export const localNoteStore: NoteStore | null = createNoteStore(sqliteBackend(() => openDatabaseAsync("fm-notes.db")));
