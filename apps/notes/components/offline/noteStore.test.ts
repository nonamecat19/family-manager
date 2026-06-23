import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { createNoteStore, type NoteStore } from "./noteStore.ts";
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

function open(database = new DatabaseSync(":memory:")): NoteStore {
  return createNoteStore(sqliteBackend(async () => driver(database)));
}

const ann = { userId: "ann", familyId: "home" };
const bob = { userId: "bob", familyId: "home" };
const moved = { userId: "ann", familyId: "new" };

const changes = (cursor: string, ...ids: string[]) => changesFrom("", cursor, ...ids);

const changesFrom = (from: string, cursor: string, ...ids: string[]) => ({
  from,
  notes: ids.map((id) => ({ id, data: `note ${id}` })),
  notebooks: [{ id: "n1", data: "book" }],
  removedNoteIds: [],
  removedNotebookIds: [],
  cursor,
});

test("changes and the cursor are stored per person and family", async () => {
  const store = open();
  await store.applyChanges(ann, changes("c1", "1", "2"));
  await store.applyChanges(ann, { ...changesFrom("c1", "c2"), removedNoteIds: ["1"] });
  assert.deepEqual(await store.listNotes(ann), [{ id: "2", data: "note 2" }]);
  assert.equal(await store.cursor(ann), "c2");
  assert.deepEqual(await store.getNote(ann, "1"), null);
  assert.deepEqual(await store.listNotes(bob), []);
  assert.equal(await store.cursor(moved), "");
});

const held = (id: string, familyId = "home") => ({ id, familyId, data: `data ${id}` });

test("unsent entries survive a reopen, are replaced by key and are kept apart per person", async () => {
  const database = new DatabaseSync(":memory:");
  const store = open(database);
  await store.putPending("ann", held("edit:1"));
  await store.putPending("ann", { ...held("edit:1"), data: "newer" });
  await store.putPending("ann", held("captures"));
  await store.putPending("bob", held("edit:1"));
  await store.applyChanges(ann, { ...changes("c"), removedNoteIds: ["1"] });
  const reopened = open(database);
  assert.deepEqual(await reopened.pending("ann"), [
    { id: "captures", familyId: "home", data: "data captures" },
    { id: "edit:1", familyId: "home", data: "newer" },
  ]);
  assert.equal((await reopened.pending("bob")).length, 1);
  assert.deepEqual(await reopened.pending("an"), []);
});

test("an entry is removed on its own", async () => {
  const store = open();
  await store.putPending("ann", held("edit:1"));
  await store.putPending("ann", held("edit:2"));
  await store.removePending("ann", ["edit:1"]);
  assert.deepEqual((await store.pending("ann")).map((item) => item.id), ["edit:2"]);
});

test("a write that fails leaves nothing behind", async () => {
  const store = open();
  const unwritable = {} as unknown as string;
  await store.applyChanges(ann, changes("c", "1"));
  await assert.rejects(
    store.applyChanges(ann, { ...changesFrom("c", "d", "2"), notes: [{ id: "2", data: "ok" }, { id: "3", data: unwritable }] }),
  );
  assert.deepEqual((await store.listNotes(ann)).map((item) => item.id), ["1"]);
  assert.equal(await store.cursor(ann), "c");
});

test("a reset replaces the copy of one scope only", async () => {
  const store = open();
  await store.applyChanges(ann, changes("a", "1", "2"));
  await store.applyChanges(bob, changes("b", "9"));
  await store.applyChanges(ann, { ...changesFrom("a", "c", "3"), reset: true });
  assert.deepEqual((await store.listNotes(ann)).map((item) => item.id), ["3"]);
  assert.equal((await store.listNotes(bob)).length, 1);
});

test("wiping the cache leaves unsent entries and a chosen scope", async () => {
  const store = open();
  await store.applyChanges(ann, changes("a", "1"));
  await store.applyChanges(bob, changes("b", "2"));
  await store.putPending("ann", held("edit:1"));
  await store.wipeReplica(bob);
  assert.deepEqual(await store.listNotes(ann), []);
  assert.equal(await store.cursor(ann), "");
  assert.equal((await store.listNotes(bob)).length, 1);
  await store.wipeReplica();
  assert.deepEqual(await store.listNotes(bob), []);
  assert.equal((await store.pending("ann")).length, 1);
});

test("a saved note replaces its copy and never brings back a note that was removed", async () => {
  const store = open();
  await store.applyChanges(ann, changes("c", "5"));
  await store.putNote(ann, { id: "5", data: "five" });
  assert.deepEqual(await store.getNote(ann, "5"), { id: "5", data: "five" });
  await store.applyChanges(bob, changes("c", "5"));
  await store.removeNote(ann, "5");
  assert.notEqual(await store.getNote(bob, "5"), null);
  await store.putNote(ann, { id: "5", data: "late answer" });
  assert.equal(await store.getNote(ann, "5"), null);
});

test("a page read before another tab erased the copy is not applied", async () => {
  const store = open();
  await store.applyChanges(ann, changes("c1", "1"));
  await store.wipeReplica();
  await assert.rejects(store.applyChanges(ann, changesFrom("c1", "c2", "2")));
  assert.equal(await store.cursor(ann), "");
});

test("a moved entry keeps its text and can be taken once", async () => {
  const store = open();
  await store.putPending("ann", held("w1:edit:1"));
  assert.equal((await store.movePending("ann", "w1:edit:1", "w2:edit:1"))?.data, "data w1:edit:1");
  assert.equal(await store.movePending("ann", "w1:edit:1", "w3:edit:1"), null);
  assert.deepEqual((await store.pending("ann")).map((item) => item.id), ["w2:edit:1"]);
});

test("five thousand notes are written and listed", async () => {
  const store = open();
  const ids = Array.from({ length: 5000 }, (_, i) => String(i));
  await store.applyChanges(ann, changes("c", ...ids));
  assert.equal((await store.listNotes(ann)).length, 5000);
});
