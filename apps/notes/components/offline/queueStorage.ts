import type { NoteStore } from "./noteStore.ts";
import { QUEUE_FILE_VERSION, asQueueFile, type QueueFile, type QueueStorage } from "./store.ts";

export interface LegacyQueueFiles {
  read: (ownerId: string) => Promise<string | null>;
  remove: (ownerId: string) => Promise<void>;
}

const CAPTURES = "captures";

function parse(contents: string, ownerId: string): QueueFile | null {
  try {
    const file = asQueueFile(JSON.parse(contents));
    return file && file.ownerId === ownerId ? file : null;
  } catch {
    return null;
  }
}

export function storeBackedQueue(store: NoteStore, legacy: LegacyQueueFiles): QueueStorage {
  const put = (ownerId: string, contents: string) =>
    store.putPending(ownerId, { id: CAPTURES, familyId: "", data: contents });

  const write = async (ownerId: string, contents: string) => {
    if (parse(contents, ownerId)?.notes.length === 0) await store.removePending(ownerId, CAPTURES);
    else await put(ownerId, contents);
  };

  return {
    read: async (ownerId) => {
      const held = (await store.pending(ownerId)).find((entry) => entry.id === CAPTURES);
      let file = held ? parse(held.data, ownerId) : null;
      if (held && file && file.notes.length === 0) await store.removePending(ownerId, CAPTURES);
      if (held && !file) {
        await store.putPending(ownerId, { id: `${CAPTURES}-unreadable-${Date.now()}`, familyId: "", data: held.data });
        await store.removePending(ownerId, CAPTURES);
      }

      let text: string | null = null;
      try {
        text = await legacy.read(ownerId);
      } catch (error) {
        console.warn("[notes] the earlier capture queue could not be read", error);
      }
      const old = text === null ? null : parse(text, ownerId);
      if (old) {
        const known = new Set((file?.notes ?? []).map((note) => note.clientId));
        file = {
          version: QUEUE_FILE_VERSION,
          ownerId,
          notes: [...(file?.notes ?? []), ...old.notes.filter((note) => !known.has(note.clientId))],
        };
        await write(ownerId, JSON.stringify(file));
        await legacy.remove(ownerId);
      }
      return file ? JSON.stringify(file) : null;
    },
    write,
  };
}
