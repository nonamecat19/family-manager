import assert from "node:assert/strict";
import { test } from "node:test";

import { buildListRows } from "./listRows.ts";

const groups = [
  { label: "Today", notes: [{ id: "1" }, { id: "2" }] },
  { label: "Older", notes: [{ id: "3" }] },
];
const queued = [{ clientId: "q1" }];

test("queued rows come first, then each group in order", () => {
  const rows = buildListRows(queued, groups, true);
  assert.deepEqual(
    rows.map((row) => row.key),
    ["queued:q1", "header:Today", "note:1", "note:2", "header:Older", "note:3"],
  );
});

test("headers are omitted when the density has none", () => {
  const rows = buildListRows([], groups, false);
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["note", "note", "note"],
  );
});

test("row keys are unique so the virtualized list never reuses a cell for a different note", () => {
  const rows = buildListRows(queued, groups, true);
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
});

test("appending a page keeps earlier row keys stable", () => {
  const first = buildListRows([], [{ label: "Today", notes: [{ id: "1" }] }], true).map((r) => r.key);
  const next = buildListRows([], [{ label: "Today", notes: [{ id: "1" }, { id: "2" }] }], true).map((r) => r.key);
  assert.deepEqual(next.slice(0, first.length), first);
});
