import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { NoteSchema, NoteSort, type Note } from "@fm/sdk/notes/v1/notes_pb";

import {
  filterReplicaNotes,
  scopedToken,
  showNote,
  syncReplica,
  type ChangePage,
  type ReplicaChanges,
} from "./noteOffline.ts";

const ann = { userId: "ann", familyId: "home" };
const claims: Record<string, { userId: string; familyId: string }> = {
  a: ann,
  b: { userId: "bob", familyId: "home" },
  moved: { userId: "ann", familyId: "new" },
};

test("a token is handed out only while the session is the one the edit belongs to", async () => {
  let current: string | null = "a";
  const token = scopedToken(async () => current, (value) => claims[value] ?? null, ann);
  assert.equal(await token(), "a");
  for (const other of ["b", "moved", null]) {
    current = other;
    await assert.rejects(token(), (error: ConnectError) => error.code === Code.Unauthenticated);
  }
});

const loading = { data: undefined, error: null, isPending: true };
const refusal = new ConnectError("gone", Code.NotFound);

test("an open note stays on screen while a renewed session loads it again, and only that note", () => {
  const open = showNote("1", { data: "text", error: null, isPending: false }, undefined, undefined, null);
  assert.equal(showNote("1", loading, undefined, undefined, open.shown).data, "text");
  const other = showNote("2", loading, undefined, undefined, open.shown);
  assert.deepEqual([other.data, other.isPending], [undefined, true]);
});

test("a refused note does not come back from the copy or the screen while it is asked for again", () => {
  for (const data of ["text", undefined]) {
    const refused = showNote<string>("1", { data, error: refusal, isPending: false }, "copy", undefined, null);
    assert.equal(refused.data, data);
    const again = showNote("1", loading, "copy", undefined, refused.shown);
    assert.deepEqual([again.data, again.isPending], [undefined, false]);
    assert.equal(showNote("1", loading, "copy", "my unsent edit", again.shown).data, "my unsent edit");
    const back = showNote("1", { data: "shared again", error: null, isPending: false }, undefined, undefined, again.shown);
    assert.deepEqual([back.data, back.shown.refused], ["shared again", false]);
  }
});

const page = (nextCursor: string, hasMore = false): ChangePage => ({
  notes: [],
  notebooks: [],
  removedNoteIds: [nextCursor],
  removedNotebookIds: [],
  nextCursor,
  hasMore,
});

function replica(start: string) {
  const applied: ReplicaChanges[] = [];
  let cursor = start;
  return {
    applied,
    cursor: async () => cursor,
    apply: async (changes: ReplicaChanges) => {
      applied.push(changes);
      cursor = changes.cursor;
    },
  };
}

test("the change feed is followed to the end", async () => {
  const store = replica("c0");
  const asked: string[] = [];
  await syncReplica(async (cursor) => {
    asked.push(cursor);
    return cursor === "c0" ? page("c1", true) : page("c2");
  }, store);
  assert.deepEqual(asked, ["c0", "c1"]);
  assert.deepEqual(store.applied.map((changes) => [changes.from, changes.reset]), [["c0", false], ["c1", false]]);
});

test("a refused cursor starts over and replaces the copy", async () => {
  const store = replica("old");
  await syncReplica(async (cursor) => {
    if (cursor === "old") throw new ConnectError("again", Code.FailedPrecondition);
    return cursor === "" ? page("c1", true) : page("c2");
  }, store);
  assert.deepEqual(store.applied.map((changes) => [changes.from, changes.reset]), [["old", true], ["c1", false]]);
});

test("a failure without a cursor, or offline, changes nothing", async () => {
  for (const [start, code] of [["", Code.FailedPrecondition], ["c0", Code.Unavailable]] as const) {
    const store = replica(start);
    await assert.rejects(syncReplica(() => Promise.reject(new ConnectError("no", code)), store));
    assert.equal(store.applied.length, 0);
  }
});

const note = (id: string, fields: Partial<Note>) => ({ ...create(NoteSchema, { id, ownerUserId: "ann" }), ...fields });

test("the local copy is filtered and sorted like the server lists", () => {
  const notes = [
    note("1", { title: "b", updatedAt: { $typeName: "google.protobuf.Timestamp", seconds: 1n, nanos: 0 } }),
    note("2", { title: "a", starred: true, updatedAt: { $typeName: "google.protobuf.Timestamp", seconds: 2n, nanos: 0 } }),
    note("3", { archived: true }),
    note("4", { ownerUserId: "bob", notebookId: "n" }),
  ];
  const ids = (filters: Parameters<typeof filterReplicaNotes>[1]) =>
    filterReplicaNotes(notes, filters, "ann").map((found) => found.id);
  assert.deepEqual(ids({}), ["2", "1", "4"]);
  assert.deepEqual(ids({ sort: NoteSort.TITLE }), ["4", "2", "1"]);
  assert.deepEqual(ids({ starredOnly: true }), ["2"]);
  assert.deepEqual(ids({ archivedOnly: true }), ["3"]);
  assert.deepEqual(ids({ sharedOnly: true }), ["4"]);
  assert.deepEqual(ids({ notebookId: "n" }), ["4"]);
});
