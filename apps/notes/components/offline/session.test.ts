import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import type { PendingEdit } from "@fm/api/journal";
import type { Note } from "@fm/sdk/notes/v1/notes_pb";

import { createNoteStore, type NoteStore } from "./noteStore.ts";
import { OfflineSession, type SessionCodec } from "./session.ts";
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

function open(database: DatabaseSync): NoteStore {
  return createNoteStore(sqliteBackend(async () => driver(database)));
}

const json = (value: unknown) => JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? `${item}n` : item));
const revive = (data: string) => JSON.parse(data, (_key, item) => (typeof item === "string" && /^\d+n$/.test(item) ? BigInt(item.slice(0, -1)) : item));

const codec: SessionCodec = {
  encodeEdit: json,
  decodeEdit: revive,
  encodeNote: json,
  decodeNote: revive,
  encodeNotebook: json,
  decodeNotebook: revive,
};

const ann = { userId: "ann", familyId: "home" };
const bob = { userId: "bob", familyId: "home" };

function edit(noteId: string, text: string): PendingEdit {
  const snapshot = { title: "t", titleRevision: 1, blocks: [{ id: "b", type: 1, text }] };
  return { noteId, version: 3n, base: snapshot, queue: [], draft: snapshot, placeholder: "" } as unknown as PendingEdit;
}

async function started(store: NoteStore, scope = ann): Promise<OfflineSession> {
  const session = new OfflineSession(store, scope, codec);
  await session.load();
  return session;
}

test("an unsent edit survives a restart and only its owner sees it", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  await first.save("7", edit("7", "typed offline"));
  first.close();

  const again = await started(open(database));
  assert.equal(again.restore("7")?.draft.blocks[0]?.text, "typed offline");
  assert.equal(again.snapshot().edits.length, 1);
  assert.equal((await started(open(database), bob)).entries().length, 0);
});

test("a cleared edit is gone after a restart", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  await first.save("7", edit("7", "x"));
  await first.save("7", null);
  assert.equal((await started(open(database))).entries().length, 0);
});

test("an edit made in another family is deleted with a notice that stays until dismissed", async () => {
  const database = new DatabaseSync(":memory:");
  const old = await started(open(database));
  await old.save("7", edit("7", "old family"));
  await old.save("8", edit("8", "old family too"));

  const moved = await started(open(database), { userId: "ann", familyId: "new" });
  assert.equal(moved.entries().length, 0);
  assert.equal(moved.snapshot().notice, 2);

  const later = await started(open(database), { userId: "ann", familyId: "new" });
  assert.equal(later.snapshot().notice, 2);
  await later.dismissNotice();
  assert.equal((await started(open(database), { userId: "ann", familyId: "new" })).snapshot().notice, 0);
});

test("without a family nothing is loaded and nothing is deleted", async () => {
  const database = new DatabaseSync(":memory:");
  const old = await started(open(database));
  await old.save("7", edit("7", "held"));
  const none = await started(open(database), { userId: "ann", familyId: "" });
  assert.equal(none.entries().length, 0);
  assert.equal(none.snapshot().notice, 0);
  assert.equal((await started(open(database))).entries().length, 1);
});

test("starting a session erases the cached notes of everyone else and keeps its own", async () => {
  const store = open(new DatabaseSync(":memory:"));
  const note = { id: "1", title: "mine" } as unknown as Note;
  const session = await started(store);
  await session.apply({ notes: [note], notebooks: [], removedNoteIds: [], removedNotebookIds: [], cursor: "c", reset: false });
  const restarted = await started(store);
  assert.equal((await restarted.notes())[0]?.title, "mine");
  assert.equal(await restarted.cursor(), "c");
  const other = await started(store, bob);
  assert.equal((await other.notes()).length, 0);
  assert.equal((await restarted.notes()).length, 0);
  assert.equal(await restarted.cursor(), "");
});

test("saving fails until the store is read, and a failed write is retried by the next save", async () => {
  const database = new DatabaseSync(":memory:");
  const base = open(database);
  const session = new OfflineSession(base, ann, codec);
  await assert.rejects(session.save("7", edit("7", "x")));

  let failing = true;
  const flaky: NoteStore = {
    ...base,
    putPending: (userId, entry) => (failing ? Promise.reject(new Error("full")) : base.putPending(userId, entry)),
  };
  const live = await started(flaky);
  await assert.rejects(live.save("7", edit("7", "first")));
  failing = false;
  await live.save("7", edit("7", "second"));
  assert.equal((await started(open(database))).restore("7")?.draft.blocks[0]?.text, "second");
});

test("a confirmed sign-out deletes the owner's edits and no one else's", async () => {
  const database = new DatabaseSync(":memory:");
  const mine = await started(open(database));
  const theirs = await started(open(database), bob);
  await mine.save("7", edit("7", "mine"));
  await theirs.save("9", edit("9", "theirs"));
  await mine.wipeOwn();
  await assert.rejects(mine.save("7", edit("7", "late")));
  assert.equal((await started(open(database))).entries().length, 0);
  assert.equal((await started(open(database), bob)).entries().length, 1);
});

test("an edit that cannot be read is kept and listed", async () => {
  const database = new DatabaseSync(":memory:");
  const store = open(database);
  await store.putPending("ann", { id: "edit:7", familyId: "home", data: "{broken" });
  const session = await started(store);
  const [aside] = session.snapshot().unreadable;
  assert.match(aside ?? "", /^unreadable:edit:7:/);
  assert.deepEqual((await store.pending("ann")).map((entry) => entry.id), [aside]);
  await session.save("7", edit("7", "typed again"));
  assert.equal((await store.pending("ann")).length, 2);
  assert.deepEqual((await started(store)).snapshot().unreadable, [aside]);
  await session.discardUnreadable(aside ?? "");
  assert.equal((await store.pending("ann")).length, 1);
});

test("closing a session still writes what was queued, and the next session sees it", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  const saving = first.save("7", edit("7", "last words"));
  first.close();
  await saving;
  await assert.rejects(first.save("7", edit("7", "too late")));
  const moved = await started(open(database), { userId: "ann", familyId: "new" });
  assert.equal(moved.snapshot().notice, 1);
});

test("the count of held entries comes from the store", async () => {
  const database = new DatabaseSync(":memory:");
  const session = await started(open(database));
  await session.save("7", edit("7", "a"));
  assert.equal(await session.held(), 1);
  assert.equal(await (await started(open(database), bob)).held(), 0);
});
