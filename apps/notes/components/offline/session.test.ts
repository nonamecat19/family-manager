import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import type { PendingEdit } from "@fm/api/journal";
import type { Note } from "@fm/sdk/notes/v1/notes_pb";

import { createNoteStore, type NoteStore } from "./noteStore.ts";
import { FAMILY_CHANGED, FAMILY_UNKNOWN } from "./captures.ts";
import { localPresence, lockPresence, type LockManagerLike } from "./presence.ts";
import { OfflineSession, type LegacyQueueFiles, type SessionCodec } from "./session.ts";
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
  ownText: (held) => {
    const before = held.base.blocks.map((block) => block.text);
    return held.draft.blocks.map((block) => block.text).filter((text) => !before.includes(text)).join();
  },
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

const moved = { userId: "ann", familyId: "new" };

interface Options {
  scope?: typeof ann;
  presence?: ReturnType<typeof localPresence>;
  legacy?: LegacyQueueFiles;
}

async function started(store: NoteStore, options: Options = {}): Promise<OfflineSession> {
  const { scope = ann, presence = localPresence(), legacy } = options;
  const session = new OfflineSession(scope, { store, codec, presence, legacy });
  await session.load();
  return session;
}

function browser() {
  const names = new Set<string>();
  const locks: LockManagerLike = {
    request: async (name, callback) => {
      names.add(name);
      try {
        await callback();
      } finally {
        names.delete(name);
      }
    },
    query: async () => ({ held: [...names].map((name) => ({ name })) }),
  };
  const store = open(new DatabaseSync(":memory:"));
  return {
    tab: (scope = ann) => started(store, { scope, presence: lockPresence(locks) }),
    crash: () => names.clear(),
  };
}

const textOf = (session: OfflineSession, key: string) => session.restore(key)?.draft.blocks[0]?.text;
const note = (clientId: string) => ({ clientId, notebookId: "", title: clientId, blocks: [], capturedAt: 1 });
const captured = (session: OfflineSession) => session.snapshot().captures.map((item) => item.clientId);

test("an unsent edit survives a restart and only its owner sees it", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  await first.save("7", edit("7", "typed offline"));
  const again = await started(open(database));
  assert.equal(textOf(again, "7"), "typed offline");
  assert.equal((await started(open(database), { scope: bob })).entries().length, 0);
  await again.save("7", null);
  assert.equal((await started(open(database))).entries().length, 0);
});

test("edits made in another family are deleted with a notice that adds up until dismissed", async () => {
  const database = new DatabaseSync(":memory:");
  const old = await started(open(database));
  await old.save("7", edit("7", "old family"));
  await old.save("8", edit("8", "old family too"));
  const first = await started(open(database), { scope: moved });
  assert.equal(first.entries().length, 0);
  assert.equal(first.snapshot().notice, 2);
  await first.save("9", edit("9", "new family"));
  const later = await started(open(database));
  assert.equal(later.snapshot().notice, 3);
  assert.equal((await later.held()).length, 0);
  await later.dismissNotice();
  assert.equal((await started(open(database))).snapshot().notice, 0);
});

test("text typed for a former family stays readable after joining another one, without the rest of the note", async () => {
  const database = new DatabaseSync(":memory:");
  const theirs = edit("7", "theirs");
  const typed = { ...theirs, draft: { ...theirs.draft, blocks: [...theirs.draft.blocks, ...edit("7", "mine").draft.blocks] } };
  await (await started(open(database))).save("7", typed);
  await started(open(database), { scope: { userId: "ann", familyId: "" } });
  for (const scope of [moved, moved, ann]) {
    const session = await started(open(database), { scope });
    assert.deepEqual(session.entries(), []);
    assert.equal(session.snapshot().notice, 0);
    assert.deepEqual(session.snapshot().drafts.map(({ text, stray, familyId }) => [text, stray, familyId]), [["mine", true, "home"]]);
    assert.equal((await session.held()).length, 1);
  }
  const last = await started(open(database), { scope: moved });
  last.setDraft(last.snapshot().drafts[0]?.key ?? "", "");
  assert.equal((await last.held()).length, 0);
});

test("without a family no edit is loaded and none is deleted", async () => {
  const database = new DatabaseSync(":memory:");
  await (await started(open(database))).save("7", edit("7", "held"));
  const none = await started(open(database), { scope: { userId: "ann", familyId: "" } });
  assert.equal(none.entries().length, 0);
  assert.equal(none.snapshot().notice, 0);
  assert.equal((await none.held()).length, 1);
  assert.equal((await started(open(database))).entries().length, 1);
});

test("starting a session erases the cached notes of everyone else and keeps its own", async () => {
  const store = open(new DatabaseSync(":memory:"));
  const mine = { id: "1", title: "mine" } as unknown as Note;
  const session = await started(store);
  await session.apply({ notes: [mine], notebooks: [], removedNoteIds: [], removedNotebookIds: [], from: "", cursor: "c", reset: false });
  const restarted = await started(store);
  assert.equal((await restarted.notes())[0]?.title, "mine");
  const other = await started(store, { scope: bob });
  assert.equal((await other.notes()).length, 0);
  assert.equal((await restarted.notes()).length, 0);
  assert.equal(await restarted.cursor(), "");
});

test("a person who left the family loses the local copy for good and keeps the unsent text", async () => {
  const database = new DatabaseSync(":memory:");
  const held = { id: "1", title: "family note" } as unknown as Note;
  const changes = { notes: [held], notebooks: [], removedNoteIds: [], removedNotebookIds: [], from: "", cursor: "c", reset: false };
  const first = await started(open(database));
  assert.equal(first.snapshot().member, false);
  await first.confirmFamily();
  await first.apply(changes);
  await first.save("7", edit("7", "mine"));
  const again = await started(open(database));
  assert.equal(again.snapshot().member, true);
  await again.leaveFamily();
  await again.apply(changes);
  await again.add(held);
  assert.equal(again.snapshot().member, false);
  const restarted = await started(open(database));
  assert.equal(restarted.snapshot().member, false);
  assert.deepEqual(await restarted.notes(), []);
  assert.equal(textOf(restarted, "7"), "mine");
  await again.confirmFamily();
  assert.equal((await started(open(database))).snapshot().member, true);
});

test("saving fails until the store is read, and a failed write is retried by the next save", async () => {
  const database = new DatabaseSync(":memory:");
  const base = open(database);
  const unread = new OfflineSession(ann, { store: base, codec, presence: localPresence() });
  await assert.rejects(unread.save("7", edit("7", "x")));
  let failing = true;
  const flaky: NoteStore = {
    ...base,
    putPending: (userId, entry) => (failing ? Promise.reject(new Error("full")) : base.putPending(userId, entry)),
  };
  const live = await started(flaky);
  await assert.rejects(live.save("7", edit("7", "first")));
  await assert.rejects(live.capture(note("a")));
  assert.deepEqual(captured(live), []);
  failing = false;
  await live.save("7", edit("7", "second"));
  assert.equal(textOf(await started(open(database)), "7"), "second");
});

test("a confirmed sign-out deletes what was counted and nothing that came later", async () => {
  const database = new DatabaseSync(":memory:");
  const theirs = await started(open(database), { scope: bob });
  await theirs.save("9", edit("9", "theirs"));
  const mine = await started(open(database));
  await mine.save("7", edit("7", "mine"));
  await mine.capture(note("a"));
  await mine.capture(note("b"));
  mine.setDraft("comment-7", "half a comment");
  const counted = await mine.held();
  assert.equal(counted.length, 4);
  await mine.save("8", edit("8", "typed after the question"));
  await mine.wipe(counted);
  await assert.rejects(mine.save("7", edit("7", "late")));
  const after = await started(open(database));
  assert.deepEqual(after.entries().map((entry) => entry.key), ["8"]);
  assert.deepEqual(captured(after), []);
  assert.equal(after.draft("comment-7"), "");
  assert.equal((await started(open(database), { scope: bob })).entries().length, 1);
});

test("text typed into a counted row after the sign-out question is kept", async () => {
  const database = new DatabaseSync(":memory:");
  const mine = await started(open(database));
  await mine.save("7", edit("7", "counted"));
  mine.setDraft("comment-7", "half");
  const counted = await mine.held();
  mine.setDraft("comment-7", "half a comment");
  await mine.save("7", edit("7", "counted and more"));
  await mine.wipe(counted);
  const after = await started(open(database));
  assert.equal(textOf(after, "7"), "counted and more");
  assert.equal(after.draft("comment-7"), "half a comment");
});

test("text written between the listing and the move of a row is the text that is taken over", async () => {
  const base = open(new DatabaseSync(":memory:"));
  const old = await started(base);
  await old.save("7", edit("7", "early"));
  old.setDraft("comment-7", "early");
  await old.held();
  const slow: NoteStore = {
    ...base,
    movePending: async (userId, from, to, data) => {
      const late = from.includes(":edit:") ? json(edit("7", "late")) : "late";
      await base.putPending(userId, { id: from, familyId: "home", data: late });
      return base.movePending(userId, from, to, data);
    },
  };
  const next = await started(slow);
  assert.equal(textOf(next, "7"), "late");
  assert.equal(next.draft("comment-7"), "late");
});

test("text written between the listing and the move of a former family's row is kept", async () => {
  for (const early of ["early", ""]) {
    const base = open(new DatabaseSync(":memory:"));
    const typed = edit("7", "late");
    const late = { ...typed, base: { ...typed.base, blocks: [] } };
    const old = await started(base);
    await old.save("7", early === "" ? { ...typed, draft: typed.base } : edit("7", early));
    await old.held();
    let written = false;
    const slow: NoteStore = {
      ...base,
      movePending: async (userId, from, to, data) => {
        if (!written) await base.putPending(userId, { id: from, familyId: "home", data: json(late) });
        written = true;
        return base.movePending(userId, from, to, data);
      },
    };
    const next = await started(slow, { scope: moved });
    assert.deepEqual(next.snapshot().drafts.map(({ text }) => text), ["late"]);
    assert.equal(next.snapshot().notice, 0);
    assert.equal((await next.held()).length, 1);
  }
});

test("a note read again after a refusal returns to the local copy without replacing a newer one", async () => {
  const session = await started(open(new DatabaseSync(":memory:")));
  const copy = (title: string) => ({ id: "1", title }) as unknown as Note;
  await session.add(copy("back"));
  await session.add(copy("older"));
  assert.equal((await session.note("1"))?.title, "back");
  await session.forget("1");
  assert.equal(await session.note("1"), null);
});

test("damaged entries are kept, listed and discarded one by one", async () => {
  const database = new DatabaseSync(":memory:");
  const store = open(database);
  await store.putPending("ann", { id: "w0:edit:7", familyId: "home", data: "{broken" });
  await store.putPending("ann", { id: "w0:capture:a", familyId: "home", data: "[]" });
  database.prepare("INSERT INTO outbox (key, value) VALUES (?, ?)").run("ann\u001fw0:edit:8", "not json");
  const session = await started(store);
  assert.equal(session.snapshot().unreadable.length, 3);
  assert.equal(session.snapshot().notice, 0);
  const again = await started(store);
  assert.equal(again.snapshot().unreadable.length, 3);
  await again.discardUnreadable(again.snapshot().unreadable[0] ?? "");
  assert.equal((await started(store)).snapshot().unreadable.length, 2);
});

test("closing a session still writes what was queued, and the next session waits for it", async () => {
  const database = new DatabaseSync(":memory:");
  const presence = localPresence();
  const first = await started(open(database), { presence });
  void first.save("7", edit("7", "last words"));
  first.close();
  await assert.rejects(first.save("7", edit("7", "too late")));
  assert.equal(textOf(await started(open(database), { presence }), "7"), "last words");
});

test("two tabs editing one note keep their own rows, and both texts are found afterwards", async () => {
  const { tab, crash } = browser();
  const one = await tab();
  const two = await tab();
  await one.save("7", edit("7", "from one"));
  await two.save("7", edit("7", "from two"));
  await one.save("7", edit("7", "from one, more"));
  await two.adopt();
  assert.equal(two.entries().length, 1);
  crash();
  const next = await tab();
  assert.deepEqual(next.entries().map(({ key }) => key), ["7", "7~1"]);
  assert.deepEqual(next.entries().map(({ key }) => textOf(next, key)).sort(), ["from one, more", "from two"]);
  await next.save("7", null);
  crash();
  const last = await tab();
  assert.equal(last.entries().length, 1);
  assert.equal(last.entries()[0]?.key, "7");
});

test("one tab finishing an edit or signing out leaves the other tab's text alone", async () => {
  const { tab, crash } = browser();
  const one = await tab();
  const two = await tab();
  await one.save("7", edit("7", "one"));
  await two.save("7", edit("7", "two"));
  await two.capture(note("b"));
  two.setDraft("comment-7", "typing");
  await one.save("7", null);
  assert.deepEqual(await one.held(), []);
  await one.save("7", edit("7", "one again"));
  const counted = await one.held();
  assert.equal(counted.length, 1);
  await one.wipe(counted);
  crash();
  const next = await tab();
  assert.equal(textOf(next, "7"), "two");
  assert.deepEqual(captured(next), ["b"]);
  assert.equal(next.draft("comment-7"), "typing");
});

test("a tab picks up what a closed tab left without touching its own open note", async () => {
  const { tab } = browser();
  const one = await tab();
  const two = await tab();
  await one.save("7", edit("7", "left behind"));
  one.setDraft("comment-7", "left comment");
  await one.capture(note("a"));
  await two.save("7", edit("7", "open here"));
  one.close();
  await new Promise((resolve) => setImmediate(resolve));
  await two.adopt();
  assert.equal(textOf(two, "7"), "open here");
  assert.equal(two.entries().length, 2);
  assert.deepEqual(captured(two), ["a"]);
  assert.equal(two.draft("comment-7"), "");
  assert.deepEqual(two.snapshot().drafts.map((draft) => [draft.text, draft.stray]), [["left comment", true]]);
});

test("typed text survives a restart and is cleared only if it did not change while sending", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  first.setDraft("comment-7", "hello");
  first.clearDraft("comment-7", "hel");
  first.close();
  const again = await started(open(database));
  assert.equal(again.draft("comment-7"), "hello");
  assert.equal((await started(open(database), { scope: bob })).snapshot().drafts.length, 0);
  const elsewhere = await started(open(database), { scope: moved });
  assert.equal(elsewhere.draft("comment-7"), "");
  assert.equal(elsewhere.snapshot().drafts[0]?.stray, true);
  elsewhere.close();
  const home = await started(open(database));
  assert.equal(home.draft("comment-7"), "hello");
  home.clearDraft("comment-7", " hello ");
  assert.equal((await home.held()).length, 0);
});

test("typed text that cannot be stored says so, counts at sign-out and is stored later", async () => {
  const base = open(new DatabaseSync(":memory:"));
  let failing = true;
  const flaky: NoteStore = {
    ...base,
    putPending: (userId, entry) => (failing ? Promise.reject(new Error("full")) : base.putPending(userId, entry)),
  };
  const session = await started(flaky);
  session.setDraft("comment-7", "hello");
  assert.deepEqual(await session.held(), []);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(session.snapshot().unstored, true);
  assert.equal(session.typed(), 1);
  failing = false;
  await session.adopt();
  assert.equal((await session.held()).length, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(session.snapshot().unstored, false);
});

test("a tab still in the old family leaves edits for the new one alone", async () => {
  const { tab, crash } = browser();
  const stale = await tab();
  const fresh = await tab(moved);
  await fresh.save("7", edit("7", "for the new family"));
  fresh.close();
  await new Promise((resolve) => setImmediate(resolve));
  await stale.adopt();
  assert.equal(stale.snapshot().notice, 0);
  crash();
  assert.equal(textOf(await tab(moved), "7"), "for the new family");
});

test("captures are sent once each, refused ones stay, and other families' are never sent", async () => {
  const database = new DatabaseSync(":memory:");
  const store = open(database);
  const old = await started(store);
  await old.capture(note("old"));
  const session = await started(store, { scope: moved });
  await session.capture(note("a"));
  await session.capture(note("refused"));
  const sent: string[] = [];
  const deliver = async (item: { clientId: string }) => {
    sent.push(item.clientId);
    if (sent.length === 1) await session.capture(note("during"));
    return item.clientId === "refused" ? "NotFound" : null;
  };
  await Promise.all([session.sendCaptures(deliver), session.sendCaptures(deliver)]);
  assert.deepEqual(sent, ["a", "refused", "during"]);
  const reasons = (await started(store, { scope: moved })).snapshot().captures.map((item) => item.rejection?.reason);
  assert.deepEqual(reasons.sort(), ["NotFound", FAMILY_CHANGED]);
});

test("a send answered after the session closed sends nothing more and shows nothing to the next person", async () => {
  const store = open(new DatabaseSync(":memory:"));
  const presence = localPresence();
  const mine = await started(store, { presence });
  await mine.capture(note("a"));
  await mine.capture(note("b"));
  let answer = () => {};
  const sent: string[] = [];
  const sending = mine.sendCaptures((item) => {
    sent.push(item.clientId);
    return new Promise((resolve) => {
      answer = () => resolve(null);
    });
  });
  mine.close();
  const theirs = await started(store, { presence, scope: bob });
  answer();
  await sending;
  assert.deepEqual(sent, ["a"]);
  assert.deepEqual(captured(theirs), []);
  assert.deepEqual(captured(await started(store, { presence })), ["b"]);
});

test("a capture that could not be sent waits", async () => {
  const session = await started(open(new DatabaseSync(":memory:")));
  await session.capture(note("a"));
  await assert.rejects(session.sendCaptures(() => Promise.reject(new Error("offline"))));
  assert.equal(session.snapshot().captures[0]?.rejection, undefined);
  assert.equal(session.snapshot().sending, false);
});

test("the earlier capture file moves into the store, is not sent without a family stamp, and is then removed", async () => {
  const store = open(new DatabaseSync(":memory:"));
  let file: string | null = JSON.stringify({ version: 2, ownerId: "ann", notes: [note("a"), note("b"), { text: "odd" }] });
  const legacy = {
    read: async () => file,
    remove: async () => {
      file = null;
    },
  };
  const session = await started(store, { legacy });
  assert.deepEqual(captured(session), ["a", "b"]);
  assert.equal(session.snapshot().unreadable.length, 1);
  assert.equal(file, null);
  await session.sendCaptures(() => assert.fail("sent without a family"));
  assert.equal(session.snapshot().captures[0]?.rejection?.reason, FAMILY_UNKNOWN);
  await session.refile("a");
  const sent: string[] = [];
  await session.sendCaptures(async (item) => {
    sent.push(`${item.clientId} ${item.familyId}`);
    return null;
  });
  assert.deepEqual(sent, ["a home"]);
});

test("a capture file that fails to move, or is someone else's, is left alone", async () => {
  const remove = () => assert.fail("removed");
  for (const read of [
    async () => JSON.stringify({ version: 2, ownerId: "bob", notes: [note("x")] }),
    async () => JSON.stringify([note("x")]),
    () => Promise.reject(new Error("no files")),
  ]) {
    const session = await started(open(new DatabaseSync(":memory:")), { legacy: { read, remove } });
    assert.deepEqual(captured(session), []);
    await session.capture(note("a"));
  }
});

function upload(id: string, noteId = "7") {
  return { id, noteId, fileName: `${id}.jpg`, contentType: "image/jpeg", data: "AAEC", photo: true, size: 3, afterBlockId: "", queuedAt: 1 };
}

test("a queued file survives a restart, counts at sign-out, is sent once and leaves the device when sent", async () => {
  const database = new DatabaseSync(":memory:");
  const first = await started(open(database));
  await first.queueUpload(upload("u1"));
  await first.queueUpload(upload("u2"));
  first.close();

  const session = await started(open(database));
  assert.deepEqual(session.snapshot().uploads.map((item) => item.id).sort(), ["u1", "u2"]);
  assert.equal(session.typed(), 2);
  assert.equal((await session.held()).length, 2);

  const sent: string[] = [];
  await Promise.all([
    session.sendUploads(async (item) => {
      sent.push(item.id);
      if (item.id === "u1") await session.updateUpload({ ...item, attachmentId: "a1", uploaded: true });
      return item.id === "u2" ? "NotFound" : null;
    }),
    session.sendUploads(async () => assert.fail("a second sender ran")),
  ]);
  assert.deepEqual(sent.sort(), ["u1", "u2"]);
  const after = await started(open(database));
  assert.deepEqual(after.snapshot().uploads.map((item) => [item.id, item.rejection?.reason]), [["u2", "NotFound"]]);
  assert.equal(after.snapshot().unreadable.length, 0);
});

test("a file that could not be sent keeps its upload progress, and another family's file is never sent", async () => {
  const database = new DatabaseSync(":memory:");
  const old = await started(open(database));
  await old.queueUpload(upload("old"));
  old.close();
  const session = await started(open(database), { scope: moved });
  await session.queueUpload(upload("u1"));
  await assert.rejects(
    session.sendUploads(async (item) => {
      if (item.id === "old") return assert.fail("sent into another family");
      await session.updateUpload({ ...item, attachmentId: "a1", uploaded: true });
      throw new Error("offline");
    }),
  );
  const kept = (await started(open(database), { scope: moved })).snapshot().uploads;
  assert.equal(kept.find((item) => item.id === "u1")?.attachmentId, "a1");
  assert.equal(kept.find((item) => item.id === "u1")?.rejection, undefined);
  assert.equal(kept.find((item) => item.id === "old")?.rejection?.reason, FAMILY_CHANGED);
});

test("a confirmed sign-out deletes counted files, and a discarded file is gone after a restart", async () => {
  const database = new DatabaseSync(":memory:");
  const mine = await started(open(database));
  await mine.queueUpload(upload("u1"));
  await mine.queueUpload(upload("u2"));
  await mine.discardUpload("u2");
  const counted = await mine.held();
  assert.equal(counted.length, 1);
  await mine.wipe(counted);
  assert.deepEqual((await started(open(database))).snapshot().uploads, []);
});
