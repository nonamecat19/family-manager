export interface Scope {
  userId: string;
  familyId: string;
}

export interface StoredRecord {
  id: string;
  data: string;
}

export interface PendingEntry {
  id: string;
  familyId: string;
  data: string;
}

export interface Changes {
  notes: readonly StoredRecord[];
  notebooks: readonly StoredRecord[];
  removedNoteIds: readonly string[];
  removedNotebookIds: readonly string[];
  from: string;
  cursor: string;
  reset?: boolean;
}

export interface NoteStore {
  listNotes: (scope: Scope) => Promise<StoredRecord[]>;
  getNote: (scope: Scope, id: string) => Promise<StoredRecord | null>;
  listNotebooks: (scope: Scope) => Promise<StoredRecord[]>;
  cursor: (scope: Scope) => Promise<string>;
  isMember: (scope: Scope) => Promise<boolean>;
  confirmMember: (scope: Scope) => Promise<void>;
  applyChanges: (scope: Scope, changes: Changes) => Promise<void>;
  putNote: (scope: Scope, note: StoredRecord) => Promise<void>;
  addNote: (scope: Scope, note: StoredRecord) => Promise<void>;
  removeNote: (scope: Scope, id: string) => Promise<void>;
  pending: (userId: string) => Promise<PendingEntry[]>;
  putPending: (userId: string, entry: PendingEntry) => Promise<void>;
  movePending: (userId: string, from: string, to: string, data?: string) => Promise<PendingEntry | null>;
  removePending: (userId: string, ids: readonly string[]) => Promise<void>;
  removeUnchanged: (userId: string, entries: readonly PendingEntry[]) => Promise<void>;
  wipeReplica: (keep?: Scope) => Promise<void>;
}

export const TABLES = ["notes", "notebooks", "cursors", "outbox"] as const;

export type Table = (typeof TABLES)[number];

export interface Transaction {
  get: (table: Table, key: string) => Promise<string | undefined>;
  put: (table: Table, key: string, value: string) => Promise<void>;
  remove: (table: Table, key: string) => Promise<void>;
  entries: (table: Table, prefix: string) => Promise<[string, string][]>;
}

export interface Backend {
  run: <T>(work: (transaction: Transaction) => Promise<T>) => Promise<T>;
}

const SEPARATOR = "\u001f";
const MEMBER = "member";

function replicaPrefix(scope: Scope): string {
  return `${scope.userId}${SEPARATOR}${scope.familyId}${SEPARATOR}`;
}

function outboxPrefix(userId: string): string {
  return `${userId}${SEPARATOR}`;
}

function decodeEntry(id: string, value: string): PendingEntry {
  try {
    const entry = JSON.parse(value) as Partial<PendingEntry> | null;
    if (typeof entry?.familyId === "string" && typeof entry.data === "string") {
      return { id, familyId: entry.familyId, data: entry.data };
    }
  } catch (error) {
    console.warn("[notes] an unsent entry is damaged and is kept as it is", error);
  }
  return { id, familyId: "", data: value };
}

function encodeEntry(familyId: string, data: string): string {
  return JSON.stringify({ familyId, data });
}

async function values(tx: Transaction, table: Table, prefix: string): Promise<StoredRecord[]> {
  const found = await tx.entries(table, prefix);
  return found.map(([key, data]) => ({ id: key.slice(prefix.length), data }));
}

export function createNoteStore(backend: Backend): NoteStore {
  return {
    listNotes: (scope) => backend.run((tx) => values(tx, "notes", replicaPrefix(scope))),
    getNote: (scope, id) =>
      backend.run(async (tx) => {
        const data = await tx.get("notes", replicaPrefix(scope) + id);
        return data === undefined ? null : { id, data };
      }),
    listNotebooks: (scope) => backend.run((tx) => values(tx, "notebooks", replicaPrefix(scope))),
    cursor: (scope) => backend.run(async (tx) => (await tx.get("cursors", replicaPrefix(scope))) ?? ""),
    isMember: (scope) =>
      backend.run(async (tx) => (await tx.get("cursors", replicaPrefix(scope) + MEMBER)) !== undefined),
    confirmMember: (scope) => backend.run((tx) => tx.put("cursors", replicaPrefix(scope) + MEMBER, MEMBER)),
    applyChanges: (scope, changes) =>
      backend.run(async (tx) => {
        const prefix = replicaPrefix(scope);
        if (((await tx.get("cursors", prefix)) ?? "") !== changes.from) {
          throw new Error("the local copy changed during the sync");
        }
        if (changes.reset) {
          for (const table of ["notes", "notebooks"] as const) {
            for (const [key] of await tx.entries(table, prefix)) await tx.remove(table, key);
          }
        }
        for (const id of changes.removedNoteIds) await tx.remove("notes", prefix + id);
        for (const id of changes.removedNotebookIds) await tx.remove("notebooks", prefix + id);
        for (const note of changes.notes) await tx.put("notes", prefix + note.id, note.data);
        for (const notebook of changes.notebooks) await tx.put("notebooks", prefix + notebook.id, notebook.data);
        await tx.put("cursors", prefix, changes.cursor);
      }),
    putNote: (scope, note) =>
      backend.run(async (tx) => {
        const key = replicaPrefix(scope) + note.id;
        if ((await tx.get("notes", key)) !== undefined) await tx.put("notes", key, note.data);
      }),
    addNote: (scope, note) =>
      backend.run(async (tx) => {
        const key = replicaPrefix(scope) + note.id;
        if ((await tx.get("notes", key)) === undefined) await tx.put("notes", key, note.data);
      }),
    removeNote: (scope, id) => backend.run((tx) => tx.remove("notes", replicaPrefix(scope) + id)),
    pending: (userId) =>
      backend.run(async (tx) => {
        const prefix = outboxPrefix(userId);
        const found = await tx.entries("outbox", prefix);
        return found.map(([key, value]) => decodeEntry(key.slice(prefix.length), value));
      }),
    putPending: (userId, entry) =>
      backend.run((tx) =>
        tx.put("outbox", outboxPrefix(userId) + entry.id, encodeEntry(entry.familyId, entry.data)),
      ),
    movePending: (userId, from, to, data) =>
      backend.run(async (tx) => {
        const prefix = outboxPrefix(userId);
        const value = await tx.get("outbox", prefix + from);
        if (value === undefined) return null;
        const held = decodeEntry(to, value);
        const moved = { ...held, data: data ?? held.data };
        await tx.put("outbox", prefix + to, encodeEntry(moved.familyId, moved.data));
        await tx.remove("outbox", prefix + from);
        return moved;
      }),
    removePending: (userId, ids) =>
      backend.run(async (tx) => {
        for (const id of ids) await tx.remove("outbox", outboxPrefix(userId) + id);
      }),
    removeUnchanged: (userId, entries) =>
      backend.run(async (tx) => {
        for (const { id, data } of entries) {
          const key = outboxPrefix(userId) + id;
          const value = await tx.get("outbox", key);
          if (value !== undefined && decodeEntry(id, value).data === data) await tx.remove("outbox", key);
        }
      }),
    wipeReplica: (keep) =>
      backend.run(async (tx) => {
        const kept = keep ? replicaPrefix(keep) : null;
        for (const table of ["notes", "notebooks", "cursors"] as const) {
          for (const [key] of await tx.entries(table, "")) {
            if (kept === null || !key.startsWith(kept)) await tx.remove(table, key);
          }
        }
      }),
  };
}
