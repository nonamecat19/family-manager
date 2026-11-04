import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { BlockSchema, NoteSchema, type Note } from "@fm/sdk/notes/v1/notes_pb";
import { ErrorReasonSchema } from "@fm/sdk/common/v1/errors_pb";
import { QueryClient } from "@tanstack/react-query";

import {
  NoteAccess,
  acceptNotes,
  changeNote,
  closeNotes,
  fetchNote,
  fetchOfNote,
  isNoteHidden,
  openNotes,
  refuseNotes,
  syncNotes,
  viewNote,
  withoutNotes,
  type AccessHost,
} from "./noteAccess.ts";
import { ownPlainText, ownText, type PendingEdit } from "./noteJournal.ts";
import type { ChangePage, NoteReplica } from "./noteOffline.ts";
import { scopedToken } from "./noteOffline.ts";
import { NoteSync, acquireNoteSync } from "./noteSync.ts";
import { queryKeys } from "./queryKeys.ts";

const block = (id: string, text: string) => create(BlockSchema, { id, type: 1, text });
const note = (id: string, text = "theirs", canEdit = true) =>
  create(NoteSchema, { id, title: "t", version: 1n, canEdit, blocks: [block("b", text)] });
const refusal = () => Promise.reject(new ConnectError("gone", Code.NotFound));
const offline = () => Promise.reject(new ConnectError("offline", Code.Unavailable));

function edit(noteId: string, rejected?: string): PendingEdit {
  const base = { title: "t", titleRevision: 1, blocks: [block("a", "theirs"), block("b", "shared")] };
  const draft = { ...base, blocks: [block("a", "theirs"), block("b", "shared and mine"), block("c", "new")] };
  return { noteId, version: 1n, base, queue: [], draft, placeholder: "", rejected };
}

function setUp(notes: Note[] = [], edits: PendingEdit[] = []) {
  const rows = new Map(notes.map((held) => [held.id, held]));
  const journal = new Map(edits.map((held) => [held.noteId, held]));
  let cursor = "c0";
  const replica: NoteReplica = {
    notes: async () => [...rows.values()],
    note: async (id) => rows.get(id) ?? null,
    notebooks: async () => [],
    cursor: async () => cursor,
    apply: async (changes) => {
      if (changes.reset) rows.clear();
      for (const id of changes.removedNoteIds) rows.delete(id);
      for (const held of changes.notes) rows.set(held.id, held);
      cursor = changes.cursor;
    },
    put: async (held) => void (rows.has(held.id) && rows.set(held.id, held)),
    add: async (held) => void (rows.has(held.id) || rows.set(held.id, held)),
    forget: async (id) => void rows.delete(id),
  };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const host: AccessHost = {
    access: new NoteAccess(),
    client,
    replica,
    journal: {
      restore: (key) => journal.get(key),
      entries: () => [...journal].map(([key, held]) => ({ key, edit: held })),
      save: async (key, held) => void (held ? journal.set(key, held) : journal.delete(key)),
    },
  };
  return { host, client, rows, journal };
}

const page = (fields: Partial<ChangePage>): ChangePage => ({
  notes: [],
  notebooks: [],
  removedNoteIds: [],
  removedNotebookIds: [],
  nextCursor: "c1",
  hasMore: false,
  ...fields,
});

const keys = {
  detail: queryKeys.note("1"),
  pages: [...queryKeys.notesList(), "pages"],
  shared: queryKeys.sharedWithMe(),
  search: queryKeys.noteSearch("x"),
  comments: queryKeys.noteComments("1", true),
  activity: queryKeys.noteActivity("1"),
  attachments: queryKeys.noteAttachments("1"),
  versions: queryKeys.noteVersions("1"),
  version: queryKeys.noteVersion("1", "v"),
  shares: queryKeys.noteShares("1"),
  localNote: ["notes", "replica", "scope", "note", "1"],
  localList: ["notes", "replica", "scope", "list", {}],
};

test("a refusal takes the note out of every query and the local copy and leaves other notes", async () => {
  const { host, client, rows } = setUp([note("1"), note("2", "other")]);
  const both = [note("1"), note("2", "other")];
  client.setQueryData(keys.detail, note("1"));
  client.setQueryData(keys.pages, { pages: [{ notes: both }], pageParams: [""] });
  client.setQueryData(keys.shared, { notes: both, notebooks: [] });
  client.setQueryData(keys.search, { hits: both.map(({ id }) => ({ noteId: id, title: id === "1" ? "theirs" : "other" })) });
  client.setQueryData(keys.localNote, note("1"));
  client.setQueryData(keys.localList, both);
  for (const key of [keys.comments, keys.activity, keys.attachments, keys.versions, keys.shares]) client.setQueryData(key, ["theirs"]);
  client.setQueryData(keys.version, "theirs");
  assert.equal(await fetchNote(host, "1", refusal), null);
  const left = JSON.stringify(client.getQueriesData({ queryKey: ["notes"] }), (_key, value) =>
    typeof value === "bigint" ? String(value) : value,
  );
  assert.equal(left.includes("theirs"), false);
  for (const key of [keys.pages, keys.shared, keys.search, keys.localList]) {
    assert.ok(JSON.stringify(client.getQueryData(key), (_k, v) => (typeof v === "bigint" ? 0 : v)).includes("other"));
  }
  assert.deepEqual([...rows.keys()], ["2"]);
});

test("a refused note stays hidden when later requests fail, and returns only with a fetch begun after the refusal", async () => {
  const { host, rows } = setUp([note("1")]);
  const early = host.access.begin();
  await fetchNote(host, "1", refusal);
  await assert.rejects(fetchNote(host, "1", offline));
  assert.equal(isNoteHidden(host, "1"), true);
  assert.deepEqual(acceptNotes(host, [note("1")], early), []);
  assert.equal(isNoteHidden(host, "1"), true);
  assert.equal((await fetchNote(host, "1", async () => note("1", "shared again")))?.blocks[0]?.text, "shared again");
  assert.equal(isNoteHidden(host, "1"), false);
  assert.equal(rows.get("1")?.blocks[0]?.text, "shared again");
});

test("comments that arrive after the refusal are dropped, and a lost edit right empties the history", async () => {
  const { host, client } = setUp();
  let answer = (_comments: string[]) => {};
  const slow = fetchOfNote<string[]>(host, "1", keys.comments, [], () => new Promise((resolve) => (answer = resolve)));
  await fetchNote(host, "1", refusal);
  answer(["theirs"]);
  assert.deepEqual(await slow, []);
  client.setQueryData(keys.versions, ["theirs"]);
  const denied = () => Promise.reject(new ConnectError("view only", Code.PermissionDenied));
  await assert.rejects(fetchOfNote<string[]>(host, "2", keys.versions, [], denied));
  assert.deepEqual(client.getQueryData(keys.versions), []);
  assert.equal(host.access.has("2"), false);
});

test("history is emptied when a note comes back as view only, and kept while it can be edited", () => {
  const { host, client } = setUp();
  client.setQueryData(keys.versions, ["theirs"]);
  client.setQueryData(keys.comments, ["a comment"]);
  acceptNotes(host, [note("1")], host.access.begin());
  assert.deepEqual(client.getQueryData(keys.versions), ["theirs"]);
  acceptNotes(host, [note("1", "theirs", false)], host.access.begin());
  assert.deepEqual(client.getQueryData(keys.versions), []);
  assert.deepEqual(client.getQueryData(keys.comments), ["a comment"]);
});

test("a late answer to a send does not replace the mark of a lost note", async () => {
  const { host } = setUp();
  let fail = (_error: Error) => {};
  const sync = acquireNoteSync(host, "1", () =>
    new NoteSync<Note>(note("1"), {
      noteId: "1",
      nextId: () => "id",
      setTimer: () => 1,
      clearTimer: () => {},
      send: () => new Promise((_resolve, reject) => (fail = reject)),
    }),
  );
  sync.setBlocks([block("b", "mine")]);
  const sending = sync.flush();
  await Promise.resolve();
  await refuseNotes(host, ["1"]);
  fail(new ConnectError("invalid", Code.InvalidArgument));
  await sending;
  assert.equal(sync.view().rejected, "NotFound");
  assert.equal(sync.view().blocks[0]?.text, "mine");
});

test("history asked for before the note became view only is dropped", async () => {
  const { host } = setUp();
  let answer = (_versions: string[]) => {};
  const slow = fetchOfNote<string[]>(host, "1", keys.versions, [], () => new Promise((resolve) => (answer = resolve)));
  acceptNotes(host, [note("1", "theirs", false)], host.access.begin());
  answer(["theirs"]);
  assert.deepEqual(await slow, []);
  acceptNotes(host, [note("1")], host.access.begin());
  assert.deepEqual(await fetchOfNote(host, "1", keys.versions, [""], async () => ["again"]), ["again"]);
});

test("outside the family nothing is shown, asked for or sent, and no unsent edit is marked or lost", async () => {
  const { host, client, journal } = setUp([note("1")], [edit("1")]);
  const claims = { userId: "ann", familyId: "home" };
  const token = scopedToken(async () => "a", () => claims, claims, () => host.access.closed);
  client.setQueryData(keys.detail, note("1"));
  client.setQueryData(keys.pages, { pages: [{ notes: [note("1")] }], pageParams: [""] });
  host.access.remember(note("1"));
  closeNotes(host);
  assert.deepEqual(client.getQueriesData({ queryKey: ["notes"] }), []);
  assert.deepEqual([isNoteHidden(host, "1"), isNoteHidden(host, "new"), host.access.recall("1")], [true, true, undefined]);
  acceptNotes(host, [note("1")], host.access.begin());
  assert.equal(isNoteHidden(host, "1"), true);
  await assert.rejects(token(), (error: ConnectError) => error.code === Code.Unauthenticated);
  assert.equal(journal.get("1")?.rejected, undefined);
  openNotes(host);
  assert.equal(isNoteHidden(host, "1"), false);
  assert.equal(await token(), "a");
});

test("a sync that runs while the person leaves the family refuses no note", async () => {
  const { host, rows, journal } = setUp([note("1")], [edit("1")]);
  await syncNotes(host, async () => {
    closeNotes(host);
    rows.clear();
    return page({});
  });
  openNotes(host);
  assert.equal(isNoteHidden(host, "1"), false);
  assert.equal(journal.get("1")?.rejected, undefined);
});

test("a change answered with note not found refuses the note, and any other failure does not", async () => {
  const { host } = setUp();
  const gone = new ConnectError("gone", Code.NotFound);
  gone.details.push({ desc: ErrorReasonSchema, value: { reason: "note_not_found" } });
  const other = new ConnectError("no block", Code.NotFound);
  await assert.rejects(changeNote(host, "2", () => Promise.reject(other)));
  await assert.rejects(changeNote(host, "1", () => Promise.reject(gone)));
  assert.deepEqual([host.access.has("1"), host.access.has("2")], [true, false]);
});

test("a rolled back star does not bring a refused note back", async () => {
  const { host } = setUp();
  await fetchNote(host, "1", refusal);
  const gone = (id: string) => isNoteHidden(host, id);
  assert.equal(withoutNotes(keys.detail, note("1"), gone), null);
  const list = withoutNotes(keys.pages, { pages: [{ notes: [note("1"), note("2")] }] }, gone) as { pages: { notes: Note[] }[] };
  assert.deepEqual(list.pages[0]?.notes.map(({ id }) => id), ["2"]);
});

test("a refusal marks the unsent edit, which hides the note after a restart and is sent again once access is back", async () => {
  const { host, journal } = setUp([note("1")], [edit("1")]);
  await refuseNotes(host, ["1"]);
  assert.equal(journal.get("1")?.rejected, "NotFound");
  assert.equal(journal.get("1")?.draft.blocks.length, 3);
  const restarted = { ...host, access: new NoteAccess() };
  assert.equal(isNoteHidden(restarted, "1"), true);
  await assert.rejects(fetchNote(restarted, "1", offline));
  assert.equal(isNoteHidden(restarted, "1"), true);
  await fetchNote(restarted, "1", async () => note("1"));
  assert.equal(isNoteHidden(restarted, "1"), false);
  assert.equal(journal.get("1")?.rejected, undefined);
  await refuseNotes(restarted, ["1"]);
  await fetchNote(restarted, "1", async () => note("1", "theirs", false));
  assert.equal(journal.get("1")?.rejected, "PermissionDenied");
});

test("a wrong refusal keeps the text in an open editor, without a store too, and sends it afterwards", async () => {
  const { host } = setUp();
  host.journal = undefined;
  host.replica = undefined;
  let sent = 0;
  let timer = () => {};
  const sync = acquireNoteSync(host, "1", () =>
    new NoteSync<Note>(note("1"), {
      noteId: "1",
      nextId: () => `id-${++sent}`,
      setTimer: (run) => (timer = run),
      clearTimer: () => (timer = () => {}),
      send: async () => ({ note: { ...note("1", "mine"), version: 2n }, conflicts: [] }),
    }),
  );
  sync.setBlocks([block("b", "mine")]);
  await fetchNote(host, "1", refusal);
  assert.equal(sync.view().rejected, "NotFound");
  const unsent = sync.unsent();
  assert.deepEqual(unsent && ownText(unsent).blocks.map(({ text }) => text), ["mine"]);
  await fetchNote(host, "1", async () => note("1"));
  assert.equal(sync.view().rejected, null);
  timer();
  await sync.flush();
  assert.equal(sync.pending, false);
});

test("the change feed refuses removed notes, those another tab removed and those a fresh start leaves out", async () => {
  const { host, rows } = setUp([note("1"), note("2"), note("3"), note("4")]);
  await syncNotes(host, async () => page({ removedNoteIds: ["1", "9"] }));
  assert.deepEqual(["1", "2", "9"].map((id) => host.access.has(id)), [true, false, true]);
  rows.delete("2");
  await syncNotes(host, async () => page({}));
  assert.equal(host.access.has("2"), true);
  await syncNotes(host, async (cursor) => {
    if (cursor !== "") throw new ConnectError("again", Code.FailedPrecondition);
    return page({ notes: [note("4")] });
  });
  assert.deepEqual(["3", "4"].map((id) => host.access.has(id)), [true, false]);
  await syncNotes(host, async () => page({ notes: [note("1")] }));
  assert.equal(host.access.has("1"), false);
});

test("an edit refused as view only is marked lost once the synced copy no longer has its note", async () => {
  const { host, journal } = setUp([note("2")], [edit("1", "PermissionDenied"), edit("2", "PermissionDenied")]);
  await syncNotes(host, async () => page({}));
  assert.deepEqual(["1", "2"].map((id) => journal.get(id)?.rejected), ["NotFound", "PermissionDenied"]);
});

test("a feed page asked for before a refusal does not write the note back to the local copy", async () => {
  const { host, rows } = setUp([note("1")]);
  await syncNotes(host, async () => {
    await refuseNotes(host, ["1"]);
    return page({ notes: [note("1")] });
  });
  assert.equal(rows.has("1"), false);
  assert.equal(host.access.has("1"), true);
});

test("an open note stays while a renewed session loads it, and an edit without a note never shows the note", () => {
  const loading = { data: undefined, isPending: true, fetchStatus: "fetching" };
  const failed = { data: undefined, isPending: false, fetchStatus: "idle" };
  const paused = { data: undefined, isPending: true, fetchStatus: "paused" };
  const base = { hidden: false, recalled: undefined, stored: undefined, reading: false, unsent: false };
  assert.equal(viewNote({ ...base, network: loading, recalled: note("1") }).data?.id, "1");
  assert.equal(viewNote({ ...base, network: loading }).isPending, true);
  assert.equal(viewNote({ ...base, network: failed, reading: true }).isPending, true);
  for (const network of [failed, paused]) {
    assert.deepEqual(viewNote({ ...base, network, unsent: true }), { data: null, isPending: false, unavailable: true });
  }
  const hidden = viewNote({ ...base, hidden: true, network: { ...failed, data: note("1") }, recalled: note("1"), stored: note("1") });
  assert.deepEqual([hidden.data, hidden.unavailable], [null, true]);
});

test("the text shown for a refused note is what the person typed, not the rest of the note", () => {
  const own = ownText(edit("1"));
  assert.equal(own.title, "");
  assert.deepEqual(own.blocks.map(({ text }) => text), ["shared and mine", "new"]);
  assert.equal(ownPlainText(edit("1")), "shared and mine\nnew");
  assert.equal(ownPlainText({ ...edit("1"), draft: edit("1").base }), "");
});

test("every refusal of a note is announced, also one of a note that is already refused", async () => {
  const { host } = setUp([note("1")]);
  const heard: string[][] = [];
  const stop = host.access.onRefused((ids) => heard.push([...ids]));
  await refuseNotes(host, ["1"]);
  await refuseNotes(host, ["1"]);
  await refuseNotes(host, []);
  stop();
  await refuseNotes(host, ["1"]);
  assert.deepEqual(heard, [["1"], ["1"]]);
});
