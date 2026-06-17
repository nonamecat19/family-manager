import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { createNoteStore, type NoteStore, type OutboxEntry } from "./noteStore.ts";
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

const entry = (opId: string): OutboxEntry => ({ opId, noteId: "1", familyId: "", data: opId });

const changes = (cursor: string, ...ids: string[]) => ({
  notes: ids.map((id) => ({ id, data: `note ${id}` })),
  notebooks: [{ id: "n1", data: "book" }],
  removedNoteIds: [],
  removedNotebookIds: [],
  cursor,
});

test("changes and the cursor are stored per person and family", async () => {
  const store = open();
  await store.applyChanges(ann, changes("c1", "1", "2"));
  await store.applyChanges(ann, { ...changes("c2"), removedNoteIds: ["1"] });
  assert.deepEqual(await store.listNotes(ann), [{ id: "2", data: "note 2" }]);
  assert.equal(await store.cursor(ann), "c2");
  assert.deepEqual(await store.getNote(ann, "1"), null);
  assert.deepEqual(await store.listNotes(bob), []);
  assert.equal(await store.cursor(moved), "");
});

test("unsent edits keep their order, survive a reopen and are not removed by a sync", async () => {
  const database = new DatabaseSync(":memory:");
  const store = open(database);
  await store.commitEdit(ann, { id: "1", data: "a" }, Array.from({ length: 11 }, (_, i) => entry(`op${i}`)));
  await store.applyChanges(ann, { ...changes("c"), removedNoteIds: ["1"] });
  await store.commitEdit(ann, { id: "1", data: "b" }, [entry("last")]);
  const reopened = await open(database).outbox("ann");
  assert.deepEqual(
    reopened.map((item) => item.opId),
    [...Array.from({ length: 11 }, (_, i) => `op${i}`), "last"],
  );
  assert.equal(reopened[0]?.familyId, "home");
});

test("sent edits are removed and refused ones are kept with the reason", async () => {
  const store = open();
  await store.commitEdit(ann, { id: "1", data: "a" }, [entry("one"), entry("two")]);
  await store.ack(ann, "one");
  await store.reject(ann, "two", "no access");
  assert.deepEqual(await store.outbox("ann"), [{ ...entry("two"), familyId: "home", rejected: "no access" }]);
});

test("a write that fails leaves nothing behind", async () => {
  const store = open();
  const broken = { ...entry("x"), data: 1n as unknown as string };
  await assert.rejects(store.commitEdit(ann, { id: "1", data: "a" }, [broken]));
  assert.equal(await store.getNote(ann, "1"), null);
  assert.deepEqual(await store.outbox("ann"), []);
});

test("wiping the cache leaves other people's unsent edits and a chosen scope", async () => {
  const store = open();
  await store.applyChanges(ann, changes("a", "1"));
  await store.applyChanges(bob, changes("b", "2"));
  await store.commitEdit(ann, { id: "1", data: "a" }, [entry("mine")]);
  await store.wipeReplica(bob);
  assert.deepEqual(await store.listNotes(ann), []);
  assert.equal(await store.cursor(ann), "");
  assert.equal((await store.listNotes(bob)).length, 1);
  await store.wipeReplica();
  assert.deepEqual(await store.listNotes(bob), []);
  assert.equal((await store.outbox("ann")).length, 1);
});

test("unsent edits are dropped per person, or per family they left", async () => {
  const store = open();
  await store.commitEdit(ann, { id: "1", data: "a" }, [entry("old")]);
  await store.commitEdit(moved, { id: "2", data: "b" }, [entry("new")]);
  await store.commitEdit(bob, { id: "1", data: "a" }, [entry("bobs")]);
  await store.wipeOutbox("ann", "home");
  assert.deepEqual((await store.outbox("ann")).map((item) => item.opId), ["new"]);
  await store.wipeOutbox("ann");
  assert.deepEqual(await store.outbox("ann"), []);
  assert.equal((await store.outbox("bob")).length, 1);
});

test("five thousand notes are written and listed", async () => {
  const store = open();
  const ids = Array.from({ length: 5000 }, (_, i) => String(i));
  await store.applyChanges(ann, changes("c", ...ids));
  assert.equal((await store.listNotes(ann)).length, 5000);
});
