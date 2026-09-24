import { indexedDbBackend, type IdbEnvironment } from "./indexedDbBackend.ts";
import { createNoteStore, type NoteStore } from "./noteStore.ts";

const environment = globalThis as unknown as Partial<IdbEnvironment>;

export const localNoteStore: NoteStore | null =
  environment.indexedDB && environment.IDBKeyRange
    ? createNoteStore(indexedDbBackend(environment as IdbEnvironment))
    : null;
