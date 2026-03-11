import assert from "node:assert/strict";
import { test } from "node:test";

import {
  androidCellsFor,
  androidSizes,
  cellsForSize,
  declareWidgets,
  dpForCells,
  iosFamilies,
  iosFamilyFor,
  platformSizes,
  widgetRoute,
} from "./declare.ts";
import {
  SNAPSHOT_VERSION,
  errorSnapshot,
  okSnapshot,
  parseSnapshot,
  serializeSnapshot,
  signedOutSnapshot,
} from "./snapshot.ts";

const NOW = new Date("2026-12-06T10:00:00.000Z");

test("size map follows the brief default", () => {
  assert.equal(iosFamilyFor("4x1"), "systemMedium");
  assert.equal(iosFamilyFor("4x2"), "systemMedium");
  assert.equal(iosFamilyFor("2x2"), "systemSmall");
  assert.equal(iosFamilyFor("2x1"), "systemSmall");
  assert.equal(iosFamilyFor("4x3"), "systemLarge");
  assert.equal(iosFamilyFor("4x4"), "systemLarge");
});

test("4x4 is a declarable size", () => {
  assert.deepEqual(androidCellsFor("4x4"), { cols: 4, rows: 4 });
  const set = declareWidgets({
    scheme: "fmtest",
    widgets: [{ id: "a", kind: "list", sizes: ["2x1", "4x4"], deepLink: "" }],
  });
  assert.deepEqual(set.widgets[0]?.sizes, ["2x1", "4x4"]);
});

test("real dimensions map back to launcher cells", () => {
  for (const size of ["2x1", "2x2", "4x1", "4x2", "4x3", "4x4"]) {
    const cells = androidCellsFor(size);
    assert.ok(cells);
    assert.deepEqual(cellsForSize(dpForCells(cells.cols), dpForCells(cells.rows)), cells);
    assert.deepEqual(cellsForSize(dpForCells(cells.cols) + 69, dpForCells(cells.rows) + 69), cells);
  }
  assert.deepEqual(cellsForSize(0, Number.NaN), { cols: 1, rows: 1 });
});

test("a size the platform cannot render is dropped", () => {
  assert.equal(iosFamilyFor("6x6"), null);
  assert.equal(androidCellsFor("6x6"), null);
  assert.deepEqual(androidSizes(["2x2", "9x9", "4x1"]), ["2x2", "4x1"]);
  assert.deepEqual(iosFamilies(["4x1", "4x2", "9x9"]), ["systemMedium"]);
  assert.deepEqual(platformSizes("ios", ["2x1", "2x2", "4x3"]), [
    "systemSmall",
    "systemLarge",
  ]);
  assert.deepEqual(platformSizes("android", ["2x1", "x"]), ["2x1"]);
  assert.deepEqual(androidCellsFor("4x3"), { cols: 4, rows: 3 });
});

test("declareWidgets validates ids and sizes and resolves routes", () => {
  const set = declareWidgets({
    scheme: "fmtest",
    widgets: [
      { id: "a", kind: "list", sizes: ["2x2"], deepLink: "/notes" },
      { id: "b", kind: "list", sizes: ["4x1", "4x2"], deepLink: "add" },
    ],
  });
  assert.equal(widgetRoute(set, "a"), "fmtest://notes");
  assert.equal(widgetRoute(set, "b"), "fmtest://add");
  assert.equal(widgetRoute(set, "zzz"), null);
  assert.throws(() =>
    declareWidgets({
      scheme: "x",
      widgets: [
        { id: "a", kind: "k", sizes: ["2x2"], deepLink: "/" },
        { id: "a", kind: "k", sizes: ["2x2"], deepLink: "/" },
      ],
    }),
  );
  assert.throws(() =>
    declareWidgets({
      scheme: "x",
      widgets: [{ id: "a", kind: "k", sizes: [], deepLink: "/" }],
    }),
  );
});

test("snapshot round-trips through JSON", () => {
  const snapshot = okSnapshot(
    "w1",
    { rows: [{ title: "Milk", done: false }] },
    NOW,
  );
  const parsed = parseSnapshot(serializeSnapshot(snapshot));
  assert.deepEqual(parsed, snapshot);
  assert.equal(parsed?.version, SNAPSHOT_VERSION);
  assert.equal(parsed?.refreshedAt, "2026-12-06T10:00:00.000Z");
});

test("error and signedOut snapshots carry no data", () => {
  for (const snapshot of [
    errorSnapshot("w1", NOW),
    signedOutSnapshot("w1", NOW),
  ]) {
    assert.equal(snapshot.data, null);
    assert.deepEqual(parseSnapshot(serializeSnapshot(snapshot)), snapshot);
  }
  assert.equal(signedOutSnapshot("w1", NOW).state, "signedOut");
  assert.equal(errorSnapshot("w1", NOW).state, "error");
});

test("parseSnapshot rejects malformed input", () => {
  assert.equal(parseSnapshot(null), null);
  assert.equal(parseSnapshot(""), null);
  assert.equal(parseSnapshot("not json"), null);
  assert.equal(parseSnapshot("[]"), null);
  const ok = okSnapshot("w1", { a: 1 }, NOW);
  assert.equal(parseSnapshot(JSON.stringify({ ...ok, version: 2 })), null);
  assert.equal(parseSnapshot(JSON.stringify({ ...ok, state: "weird" })), null);
  assert.equal(parseSnapshot(JSON.stringify({ ...ok, widgetId: "" })), null);
  assert.equal(
    parseSnapshot(JSON.stringify({ ...ok, refreshedAt: "nope" })),
    null,
  );
  assert.equal(
    parseSnapshot(JSON.stringify({ ...ok, state: "error", data: { a: 1 } })),
    null,
  );
});
