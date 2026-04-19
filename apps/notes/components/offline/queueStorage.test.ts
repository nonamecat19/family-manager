import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { createNoteStore } from "./noteStore.ts";
import { storeBackedQueue } from "./queueStorage.ts";
import { createQueueStore, type QueuedNote } from "./store.ts";
import { sqliteBackend, type SqliteDriver } from "./sqliteBackend.ts";

function driver(database: DatabaseSync): SqliteDriver {
  const statements = {
    runAsync: async (source: string, ...params: string[]) => database.prepare(source).run(...params),
    getAllAsync: async <T>(source: string, ...params: string[]) => database.prepare(source).all(...params) as T[],
  };
  return {
    execAsync: async (source) => database.exec(source),
    withExclusiveTransactionAsync: async (task) => {
      database.exec("BEGIN EXCLUSIVE");
      try {
        await task(statements);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const note = (clientId: string, title = clientId): QueuedNote => ({
  clientId,
  notebookId: "",
  title,
  blocks: [],
  capturedAt: 1,
});

function setup(files: Record<string, string> = {}) {
  const database = new DatabaseSync(":memory:");
  const store = createNoteStore(sqliteBackend(async () => driver(database)));
  const removed: string[] = [];
  const legacy = {
    read: async (owner: string) => files[owner] ?? null,
    remove: async (owner: string) => {
      removed.push(owner);
      delete files[owner];
    },
  };
  return { store, removed, files, queue: () => createQueueStore(storeBackedQueue(store, legacy)) };
}

const legacyFile = (ownerId: string, ...clientIds: string[]) =>
  JSON.stringify({ version: 2, ownerId, notes: clientIds.map((id) => note(id)) });

test("the earlier capture file is merged into the store and removed once the store holds it", async () => {
  const { queue, files, removed, store } = setup({ ann: legacyFile("ann", "a", "b") });
  const first = queue();
  await first.hydrate("ann");
  assert.deepEqual(first.snapshot().map((item) => item.clientId), ["a", "b"]);
  assert.deepEqual(removed, ["ann"]);
  assert.equal(files["ann"], undefined);
  const again = queue();
  await again.hydrate("ann");
  assert.deepEqual(again.snapshot().map((item) => item.clientId), ["a", "b"]);
  assert.equal((await store.pending("ann")).length, 1);
});

test("items already in the store win and none is duplicated or lost", async () => {
  const { queue, store } = setup();
  const first = queue();
  await first.hydrate("ann");
  await first.enqueue("ann", note("a", "stored"));
  await first.enqueue("ann", note("c"));
  const files = { ann: JSON.stringify({ version: 2, ownerId: "ann", notes: [note("a", "legacy"), note("b")] }) };
  const merged = createQueueStore(
    storeBackedQueue(store, { read: async (owner) => files[owner as "ann"] ?? null, remove: async () => {} }),
  );
  await merged.hydrate("ann");
  assert.deepEqual(merged.snapshot().map((item) => [item.clientId, item.title]), [["a", "stored"], ["c", "c"], ["b", "b"]]);
});

test("a file that is not this person's or cannot be read is left alone", async () => {
  const { queue, removed } = setup({ ann: legacyFile("bob", "x"), bob: "{not json" });
  const first = queue();
  await first.hydrate("ann");
  await queue().hydrate("bob");
  assert.deepEqual(removed, []);
  assert.deepEqual(first.snapshot(), []);
});

test("a failure reading the old file does not stop capturing", async () => {
  const database = new DatabaseSync(":memory:");
  const store = createNoteStore(sqliteBackend(async () => driver(database)));
  const queue = createQueueStore(
    storeBackedQueue(store, { read: () => Promise.reject(new Error("no files")), remove: async () => {} }),
  );
  await queue.hydrate("ann");
  await queue.enqueue("ann", note("a"));
  assert.equal(queue.snapshot().length, 1);
});

test("captures are kept per person and wiped with the person's unsent entries", async () => {
  const { queue, store } = setup();
  const mine = queue();
  await mine.hydrate("ann");
  await mine.enqueue("ann", note("a"));
  const theirs = queue();
  await theirs.hydrate("bob");
  assert.deepEqual(theirs.snapshot(), []);
  await store.wipeOutbox("ann");
  const after = queue();
  await after.hydrate("ann");
  assert.deepEqual(after.snapshot(), []);
});

test("an emptied capture file leaves no row behind to be counted", async () => {
  const { queue, store } = setup({ ann: JSON.stringify({ version: 2, ownerId: "ann", notes: [] }) });
  const first = queue();
  await first.hydrate("ann");
  assert.equal((await store.pending("ann")).length, 0);
  await first.enqueue("ann", note("a"));
  await first.dequeue("ann", "a");
  assert.equal((await store.pending("ann")).length, 0);
});
