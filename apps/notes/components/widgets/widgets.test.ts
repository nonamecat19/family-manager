import assert from "node:assert/strict";
import { test } from "node:test";

import type { SnapshotJson, WidgetSnapshot } from "@fm/widgets";

import { TICK_ACTION, tileContent, tileTitle, withoutText, type WidgetTranslate } from "./content.ts";
import { dropRefused, loadOwned, ownerOf, snapshotFor, unlessClosed, withoutRefused } from "./owned.ts";

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as WidgetTranslate;

const ann = ownerOf({ userId: "ann", familyId: "one" });

const list = {
  noteId: "n1",
  title: "Private list",
  done: 1,
  total: 2,
  items: [
    { id: "a", text: "Private open", done: false, canTick: true },
    { id: "b", text: "Private done", done: true, canTick: false },
  ],
};

const lists = { list } as unknown as SnapshotJson;
const notes = { notes: [{ id: "n1", title: "Private title", preview: "Private preview" }] } as SnapshotJson;

const ok = (data: SnapshotJson): WidgetSnapshot => ({
  version: 1,
  widgetId: "NotesRecent",
  state: "ok",
  refreshedAt: "2026-12-08T10:00:00.000Z",
  data,
});

const draw = (widgetId: string, data: SnapshotJson, hidden: boolean) =>
  tileContent({ widgetId, data, owner: ann, hidden, link: (id) => `note/${id}`, t });

test("hidden widgets carry no note text, link or tick button", () => {
  for (const [id, data] of [["NotesChecklist", lists], ["NotesRecent", notes], ["NotesStarred", notes]] as const) {
    const drawn = JSON.stringify([draw(id, data, true), tileTitle(id, data, true, t)]);
    assert.doesNotMatch(drawn, /Private|n1|FM_TICK_ITEM/);
    assert.match(drawn, /widgets\.hidden/);
  }
  assert.doesNotMatch(JSON.stringify(withoutText(list)), /Private|n1/);
});

test("a checklist offers a tick only where one is allowed", () => {
  const rows = draw("NotesChecklist", lists, false)?.rows ?? [];
  assert.deepEqual(rows.map((row) => row.title), ["☐ Private open", "☑ Private done"]);
  assert.deepEqual(rows[0]?.button, {
    label: "widgets.tick",
    action: TICK_ACTION,
    data: { owner: ann, noteId: "n1", blockId: "a", done: "1" },
  });
  assert.equal(rows[1]?.button, undefined);
});

test("a snapshot is drawn only for the person and family it was loaded for", async () => {
  const loaded = await loadOwned(async () => ann, async () => ({ NotesRecent: notes }));
  const stored = ok(loaded.NotesRecent ?? null);
  assert.deepEqual(snapshotFor(stored, ann)?.data, notes);
  assert.equal(snapshotFor(stored, ownerOf({ userId: "bob", familyId: "one" })), null);
  assert.equal(snapshotFor(stored, ownerOf({ userId: "ann", familyId: "two" })), null);
  assert.deepEqual([snapshotFor(stored, "")?.state, snapshotFor(stored, "")?.data], ["signedOut", null]);
  assert.equal(snapshotFor(ok(notes), ann), null);
});

test("notes loaded while the person or family changes are dropped", async () => {
  const owners = [ann, "two:ann"];
  await assert.rejects(loadOwned(async () => owners.shift() ?? "", async () => ({ NotesRecent: notes })));
  await assert.rejects(loadOwned(async () => "", async () => ({ NotesRecent: notes })));
});

test("after the person left the family its widgets show and load nothing, and another family's do", async () => {
  const closed = unlessClosed(ann, ann);
  assert.equal(closed, "");
  await assert.rejects(loadOwned(async () => closed, () => assert.fail("loaded")));
  const moved = ownerOf({ userId: "ann", familyId: "two" });
  assert.equal(unlessClosed(moved, ann), moved);
  assert.equal(unlessClosed(ann, ""), ann);
});

test("a refused note is taken out of the stored widgets and the others stay", () => {
  const recent = ok({ owner: ann, data: { notes: [{ id: "n1", title: "Lost" }, { id: "n2", title: "Kept" }] } });
  assert.deepEqual(withoutRefused(recent, ["n1"])?.data, { owner: ann, data: { notes: [{ id: "n2", title: "Kept" }] } });
  const checklist = ok({ owner: ann, data: lists });
  assert.deepEqual(withoutRefused(checklist, ["n1"])?.data, { owner: ann, data: { list: null } });
  assert.equal(withoutRefused(checklist, ["n2"]), null);
  assert.equal(withoutRefused(recent, ["n3"]), null);
  assert.equal(withoutRefused(null, ["n1"]), null);
});

test("a repeated refusal leaves the stored widgets alone and asks for no reload", () => {
  const stored = new Map<string, WidgetSnapshot | null>([
    ["NotesRecent", ok({ owner: ann, data: { notes: [{ id: "n1", title: "Lost" }, { id: "n2", title: "Kept" }] } })],
    ["NotesChecklist", { ...ok({ owner: ann, data: lists }), widgetId: "NotesChecklist" }],
  ]);
  const read = (id: string) => stored.get(id) ?? null;
  const writes: string[] = [];
  const refuse = () =>
    dropRefused([...stored.keys()], ["n1"], read, (id, left) => {
      writes.push(id);
      stored.set(id, left);
    });

  assert.equal(refuse(), true);
  assert.deepEqual(writes, ["NotesRecent", "NotesChecklist"]);
  for (let round = 0; round < 15; round += 1) assert.equal(refuse(), false);
  assert.deepEqual(writes, ["NotesRecent", "NotesChecklist"]);
  assert.equal(dropRefused([...stored.keys()], ["n2"], read, () => undefined), true);
  assert.equal(dropRefused([], ["n1"], () => null, () => assert.fail("nothing to write")), false);
});
