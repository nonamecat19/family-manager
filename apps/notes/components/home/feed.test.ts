import assert from "node:assert/strict";
import { test } from "node:test";

import { arrangeHome, captureAudience, draftCapture, homeQuery } from "./feed.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 9, 12);
const at = (ms: number) => ({ $typeName: "google.protobuf.Timestamp" as const, seconds: BigInt(Math.floor(ms / 1000)), nanos: 0 });
const note = (id: string, fields: { owner?: string; starred?: boolean; ago?: number } = {}) => ({
  id,
  ownerUserId: fields.owner ?? "me",
  starred: fields.starred ?? false,
  updatedAt: at(NOW - (fields.ago ?? 0)),
});

test("each filter asks the server for its own list", () => {
  assert.deepEqual(homeQuery("all"), {});
  assert.deepEqual(homeQuery("mine"), {});
  assert.deepEqual(homeQuery("shared"), { sharedOnly: true });
  assert.deepEqual(homeQuery("starred"), { starredOnly: true });
  assert.deepEqual(homeQuery("inbox"), { inboxOnly: true });
  assert.deepEqual(homeQuery("starred", "nb"), { notebookId: "nb", starredOnly: true });
  assert.deepEqual(homeQuery("inbox", "nb"), { notebookId: "nb" });
});

test("starred notes are pinned above the date groups and not repeated", () => {
  const notes = [note("1", { starred: true }), note("2"), note("3", { ago: 3 * DAY }), note("4", { ago: 30 * DAY })];
  const home = arrangeHome(notes, [notes[0]!], "all", "me", NOW);
  assert.deepEqual(home.pinned.map((n) => n.id), ["1"]);
  assert.deepEqual(
    home.groups.map((g) => [g.key, g.notes.map((n) => n.id)]),
    [["today", ["2"]], ["week", ["3"]], ["older", ["4"]]],
  );
});

test("Mine keeps only the caller's notes and empty groups are dropped", () => {
  const notes = [note("1", { owner: "ann" }), note("2", { ago: 30 * DAY })];
  const home = arrangeHome(notes, [note("5", { owner: "ann", starred: true })], "mine", "me", NOW);
  assert.deepEqual(home.pinned, []);
  assert.deepEqual(home.groups.map((g) => g.key), ["older"]);
});

test("Starred lists stars by date instead of pinning them", () => {
  const starred = [note("1", { starred: true })];
  const home = arrangeHome(starred, starred, "starred", "me", NOW);
  assert.deepEqual(home.pinned, []);
  assert.deepEqual(home.groups[0]?.notes.map((n) => n.id), ["1"]);
});

const kinds = { paragraph: 1, todo: 4 } as const;

test("a typed note takes its first line as the title", () => {
  assert.deepEqual(draftCapture("  Milk \n\n eggs ", false, kinds, 200, "List"), {
    title: "Milk",
    blocks: [{ type: 1, text: "eggs", checked: false }],
  });
  assert.equal(draftCapture(" \n ", false, kinds, 200, "List"), null);
});

test("a long first line keeps the rest in the body", () => {
  assert.deepEqual(draftCapture("Купити хліб", false, kinds, 6, "List"), {
    title: "Купити",
    blocks: [{ type: 1, text: "хліб", checked: false }],
  });
});

test("a checklist makes one unticked item per line", () => {
  assert.deepEqual(draftCapture("milk\n\nbread ", true, kinds, 200, "Checklist"), {
    title: "Checklist",
    blocks: [
      { type: 4, text: "milk", checked: false },
      { type: 4, text: "bread", checked: false },
    ],
  });
});

test("the capture field names who will see the note", () => {
  const names: Record<string, string> = { ann: "Ann", bob: "Bob" };
  const nameOf = (id: string) => names[id] ?? "";
  assert.deepEqual(captureAudience([], nameOf, "me"), { kind: "me", names: [] });
  assert.deepEqual(captureAudience([{ subject: 2, memberUserId: "" }, { subject: 1, memberUserId: "ann" }], nameOf, "me"), {
    kind: "family",
    names: [],
  });
  assert.deepEqual(
    captureAudience(
      [
        { subject: 1, memberUserId: "ann" },
        { subject: 1, memberUserId: "bob" },
        { subject: 1, memberUserId: "me" },
        { subject: 1, memberUserId: "gone" },
      ],
      nameOf,
      "me",
    ),
    { kind: "people", names: ["Ann", "Bob"] },
  );
});

test("a member of someone else's notebook is told the owner will see the note", () => {
  const nameOf = (id: string) => (id === "ann" ? "Ann" : "");
  assert.deepEqual(captureAudience([{ subject: 1, memberUserId: "me" }], nameOf, "me", "ann"), { kind: "people", names: ["Ann"] });
  assert.deepEqual(captureAudience([], nameOf, "me", "me"), { kind: "me", names: [] });
  assert.deepEqual(captureAudience([], nameOf, "me", "bob"), { kind: "people", names: [] });
});
