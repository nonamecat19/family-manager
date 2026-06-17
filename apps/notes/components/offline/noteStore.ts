export interface Scope {
  userId: string;
  familyId: string;
}

export interface StoredRecord {
  id: string;
  data: string;
}

export interface OutboxEntry {
  opId: string;
  noteId: string;
  familyId: string;
  data: string;
  rejected?: string;
}

export interface Changes {
  notes: readonly StoredRecord[];
  notebooks: readonly StoredRecord[];
  removedNoteIds: readonly string[];
  removedNotebookIds: readonly string[];
  cursor: string;
}

export interface NoteStore {
  listNotes: (scope: Scope) => Promise<StoredRecord[]>;
  getNote: (scope: Scope, id: string) => Promise<StoredRecord | null>;
  listNotebooks: (scope: Scope) => Promise<StoredRecord[]>;
  cursor: (scope: Scope) => Promise<string>;
  applyChanges: (scope: Scope, changes: Changes) => Promise<void>;
  commitEdit: (scope: Scope, note: StoredRecord, entries: readonly OutboxEntry[]) => Promise<void>;
  outbox: (userId: string) => Promise<OutboxEntry[]>;
  ack: (scope: Scope, opId: string) => Promise<void>;
  reject: (scope: Scope, opId: string, reason: string) => Promise<void>;
  wipeReplica: (keep?: Scope) => Promise<void>;
  wipeOutbox: (userId: string, familyId?: string) => Promise<void>;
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
const ORDER_DIGITS = 12;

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

async function queued(tx: Transaction, userId: string): Promise<[string, OutboxEntry][]> {
  const found = await tx.entries("outbox", outboxPrefix(userId));
  return found.map(([key, value]) => [key, JSON.parse(value) as OutboxEntry]);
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
        for (const id of changes.removedNoteIds) await tx.remove("notes", prefix + id);
        for (const id of changes.removedNotebookIds) await tx.remove("notebooks", prefix + id);
        for (const note of changes.notes) await tx.put("notes", prefix + note.id, note.data);
        for (const notebook of changes.notebooks) await tx.put("notebooks", prefix + notebook.id, notebook.data);
        await tx.put("cursors", prefix, changes.cursor);
      }),
    commitEdit: (scope, note, entries) =>
      backend.run(async (tx) => {
        await tx.put("notes", replicaPrefix(scope) + note.id, note.data);
        const prefix = outboxPrefix(scope.userId);
        const last = (await queued(tx, scope.userId)).at(-1)?.[0];
        let order = last === undefined ? 0 : Number(last.slice(prefix.length));
        for (const entry of entries) {
          order += 1;
          await tx.put(
            "outbox",
            prefix + String(order).padStart(ORDER_DIGITS, "0"),
            JSON.stringify({ ...entry, familyId: scope.familyId }),
          );
        }
      }),
    outbox: (userId) => backend.run(async (tx) => (await queued(tx, userId)).map(([, entry]) => entry)),
    ack: (scope, opId) =>
      backend.run(async (tx) => {
        for (const [key, entry] of await queued(tx, scope.userId)) {
          if (entry.opId === opId && entry.familyId === scope.familyId) await tx.remove("outbox", key);
        }
      }),
    reject: (scope, opId, reason) =>
      backend.run(async (tx) => {
        for (const [key, entry] of await queued(tx, scope.userId)) {
          if (entry.opId === opId && entry.familyId === scope.familyId) {
            await tx.put("outbox", key, JSON.stringify({ ...entry, rejected: reason }));
          }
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
    wipeOutbox: (userId, familyId) =>
      backend.run(async (tx) => {
        for (const [key, entry] of await queued(tx, userId)) {
          if (familyId === undefined || entry.familyId === familyId) await tx.remove("outbox", key);
        }
      }),
  };
}
