import { indexedDbBackend, type IdbEnvironment } from "./indexedDbBackend.ts";
import { createNoteStore, type NoteStore } from "./noteStore.ts";
import { localPresence, lockPresence, type LockManagerLike, type Presence } from "./presence.ts";
import type { LegacyQueueFiles } from "./session.ts";

const environment = globalThis as unknown as Partial<IdbEnvironment> & { navigator?: { locks?: LockManagerLike } };

export const localNoteStore: NoteStore | null =
  environment.indexedDB && environment.IDBKeyRange
    ? createNoteStore(indexedDbBackend(environment as IdbEnvironment))
    : null;

export const presence: Presence = environment.navigator?.locks
  ? lockPresence(environment.navigator.locks)
  : localPresence();

export const legacyQueue: LegacyQueueFiles | undefined = undefined;
