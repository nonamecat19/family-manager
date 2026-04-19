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
  cursor: string;
  reset?: boolean;
}

export interface NoteStore {
  listNotes: (scope: Scope) => Promise<StoredRecord[]>;
  getNote: (scope: Scope, id: string) => Promise<StoredRecord | null>;
  listNotebooks: (scope: Scope) => Promise<StoredRecord[]>;
  cursor: (scope: Scope) => Promise<string>;
  applyChanges: (scope: Scope, changes: Changes) => Promise<void>;
  putNote: (scope: Scope, note: StoredRecord) => Promise<void>;
  pending: (userId: string) => Promise<PendingEntry[]>;
  putPending: (userId: string, entry: PendingEntry) => Promise<void>;
  removePending: (userId: string, id: string) => Promise<void>;
  wipeReplica: (keep?: Scope) => Promise<void>;
  wipeOutbox: (userId: string) => Promise<void>;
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

function replicaPrefix(scope: Scope): string {
  return `${scope.userId}${SEPARATOR}${scope.familyId}${SEPARATOR}`;
}

function outboxPrefix(userId: string): string {
  return `${userId}${SEPARATOR}`;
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
    applyChanges: (scope, changes) =>
      backend.run(async (tx) => {
        const prefix = replicaPrefix(scope);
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
    putNote: (scope, note) => backend.run((tx) => tx.put("notes", replicaPrefix(scope) + note.id, note.data)),
    pending: (userId) =>
      backend.run(async (tx) => {
        const prefix = outboxPrefix(userId);
        const found = await tx.entries("outbox", prefix);
        return found.map(([key, value]) => {
          const entry = JSON.parse(value) as PendingEntry;
          return { ...entry, id: key.slice(prefix.length) };
        });
      }),
    putPending: (userId, entry) =>
      backend.run((tx) =>
        tx.put("outbox", outboxPrefix(userId) + entry.id, JSON.stringify({ familyId: entry.familyId, data: entry.data })),
      ),
    removePending: (userId, id) => backend.run((tx) => tx.remove("outbox", outboxPrefix(userId) + id)),
    wipeReplica: (keep) =>
      backend.run(async (tx) => {
        const kept = keep ? replicaPrefix(keep) : null;
        for (const table of ["notes", "notebooks", "cursors"] as const) {
          for (const [key] of await tx.entries(table, "")) {
            if (kept === null || !key.startsWith(kept)) await tx.remove(table, key);
          }
        }
      }),
    wipeOutbox: (userId) =>
      backend.run(async (tx) => {
        for (const [key] of await tx.entries("outbox", outboxPrefix(userId))) await tx.remove("outbox", key);
      }),
  };
}
