import assert from "node:assert/strict";
import { test } from "node:test";

import { androidCellsFor, dpForCells } from "./declare.ts";
import { errorSnapshot, okSnapshot, signedOutSnapshot } from "./snapshot.ts";
import {
  buildTile,
  countsLabel,
  layoutFor,
  REFRESH_CLICK_ACTION,
  rowLabel,
  rowsForHeight,
  tileLabel,
  tileView,
  type TileContent,
  type TileLabels,
  type TileModel,
  type TileOptions,
  type TileRow,
} from "./tile.ts";

const labels: TileLabels = {
  signIn: "sign in",
  errorTitle: "failed",
  retry: "retry",
  emptyTitle: "empty",
  emptyBody: "nothing",
  updatedAt: (time) => `at ${time}`,
};

function options(snapshot: TileOptions["snapshot"], rows = 1): TileOptions {
  return {
    title: "T",
    uri: "fm://x",
    snapshot,
    labels,
    buttons: [{ label: "add", uri: "fm://add" }],
    content: () => ({
      rows: Array.from({ length: rows }, (_, i) => ({ key: String(i), title: "row" })),
    }),
    formatTime: () => "12:00",
  };
}

test("signed out shows only the sign-in message", () => {
  const tile = buildTile(options(signedOutSnapshot("w")));
  assert.equal(tile.status?.heading, "sign in");
  assert.deepEqual(tile.rows, []);
  assert.deepEqual(tile.buttons, []);
});

test("an error or a missing snapshot offers a manual refresh", () => {
  for (const snapshot of [errorSnapshot("w"), null]) {
    const tile = buildTile(options(snapshot));
    assert.equal(tile.status?.heading, "failed");
    assert.equal(tile.buttons[0]?.action, REFRESH_CLICK_ACTION);
  }
});

test("ok content keeps rows, buttons and the refresh time", () => {
  const tile = buildTile(options(okSnapshot("w", {}), 2));
  assert.equal(tile.status, null);
  assert.equal(tile.rows.length, 2);
  assert.equal(tile.buttons[0]?.label, "add");
  assert.equal(tile.footer, "at 12:00");
});

test("ok without content shows the empty state and keeps the buttons", () => {
  const tile = buildTile(options(okSnapshot("w", {}), 0));
  assert.equal(tile.status?.heading, "empty");
  assert.equal(tile.buttons.length, 1);
});

test("rows scale with the widget height within bounds", () => {
  assert.equal(rowsForHeight(0), 1);
  assert.equal(rowsForHeight(110), 1);
  assert.equal(rowsForHeight(180), 3);
  assert.equal(rowsForHeight(1000), 5);
});

test("labels carry the text the widget draws", () => {
  const empty = buildTile(options(okSnapshot("w", { n: 1 }), 0));
  assert.equal(tileLabel(empty), "T, empty, nothing, at 12:00");
  assert.equal(rowLabel({ key: "1", title: "row", detail: "due" }), "row, due");
  assert.equal(rowLabel({ key: "1", title: "row" }), "row");
});

const EXISTING_WIDGET_SIZES: Record<string, readonly string[]> = {
  FinanceQuickAdd: ["4x1", "4x2"],
  FinanceMonth: ["2x2", "4x2"],
  FinanceCategory: ["2x1", "2x2"],
  FinanceBudgets: ["4x2", "4x3"],
  FinanceRecent: ["4x2", "4x3"],
  FinanceAccounts: ["2x2", "4x2"],
  NotesRecent: ["4x2", "4x3"],
  NotesStarred: ["4x2", "4x3"],
  NotesChecklist: ["4x2", "4x3"],
  NotesNew: ["2x1", "4x1"],
  RecipesToday: ["4x2", "4x3", "2x2"],
  RecipesBasket: ["4x2", "4x3", "2x2"],
  TasksToday: ["4x2", "4x3", "2x2"],
  TasksBirthdays: ["4x2", "2x2"],
};

function legacyRowCount(heightDp: number): number {
  if (!Number.isFinite(heightDp) || heightDp <= 0) return 1;
  return Math.max(1, Math.min(5, Math.floor((heightDp - 64) / 32)));
}

function sizeDp(size: string, extra = 0): { width: number; height: number } {
  const cells = androidCellsFor(size);
  assert.ok(cells, size);
  return { width: dpForCells(cells.cols) + extra, height: dpForCells(cells.rows) + extra };
}

function legacyRows(count: number): TileRow[] {
  return Array.from({ length: count }, (_, i) => ({
    key: String(i),
    title: `row ${i}`,
    detail: "detail",
    uri: `fm://row/${i}`,
    button: { label: "done", action: "FM_DONE", data: { id: String(i) } },
  }));
}

function legacyModel(rows = 8): TileModel {
  return buildTile({
    title: "T",
    uri: "fm://x",
    snapshot: okSnapshot("w", {}),
    labels,
    buttons: [{ label: "add", uri: "fm://add" }],
    content: () => ({ heading: "12", rows: legacyRows(rows) }),
    formatTime: () => "12:00",
  });
}

test("existing widgets keep their model: no counts and no adaptive layout", () => {
  assert.deepEqual(legacyModel(2), {
    title: "T",
    uri: "fm://x",
    status: null,
    heading: "12",
    rows: legacyRows(2),
    counts: [],
    buttons: [{ label: "add", uri: "fm://add" }],
    footer: "at 12:00",
    adaptive: false,
  });
});

test("existing widgets draw the same rows at every size they declare", () => {
  const model = legacyModel();
  for (const [widget, sizes] of Object.entries(EXISTING_WIDGET_SIZES)) {
    for (const size of sizes) {
      for (const extra of [0, 20, 69, 140]) {
        const { width, height } = sizeDp(size, extra);
        assert.deepEqual(
          tileView(model, width, height),
          {
            layout: "list",
            counts: [],
            items: model.rows.slice(0, legacyRowCount(height)).map((row) => ({ type: "row", row })),
            rowButtons: true,
            badges: true,
            assignees: true,
            footer: true,
          },
          `${widget} ${size} +${extra}dp`,
        );
      }
    }
  }
});

test("existing widgets keep the five-row cap", () => {
  const model = legacyModel(12);
  assert.equal(tileView(model, 400, 1000).items.length, 5);
  assert.equal(rowsForHeight(1000), 5);
});

const LAUNCHER_SIZES: Record<string, readonly (readonly [number, number])[]> = {
  "2x1": [[130, 102], [172, 109]],
  "2x2": [[130, 220], [172, 234]],
  "4x1": [[276, 102], [360, 109]],
  "4x2": [[276, 220], [360, 234]],
  "4x3": [[276, 338], [360, 359]],
  "4x4": [[276, 456], [360, 484]],
};

function launcherDp(size: string, index = 1): { width: number; height: number } {
  const sample = LAUNCHER_SIZES[size]?.[index];
  assert.ok(sample, size);
  return { width: sample[0], height: sample[1] };
}

test("the layout follows the launcher's real width and height at every brief size", () => {
  const expected: Record<string, string> = {
    "2x1": "count",
    "2x2": "compact",
    "4x1": "row",
    "4x2": "list",
    "4x3": "grouped",
    "4x4": "grouped",
  };
  for (const [size, layout] of Object.entries(expected)) {
    for (const [width, height] of LAUNCHER_SIZES[size] ?? []) {
      assert.equal(layoutFor(width, height), layout, `${size} ${width}x${height}dp`);
    }
  }
  assert.equal(layoutFor(0, 0), "count");
  assert.equal(layoutFor(Number.NaN, Number.NaN), "count");
});

test("a two-row tile on a launcher with tall cells is a list, not grouped", () => {
  assert.equal(layoutFor(360, 234), "list");
  assert.equal(layoutFor(360, 278), "list");
  assert.equal(layoutFor(360, 279), "grouped");
  assert.equal(layoutFor(360, 160), "row");
  assert.equal(layoutFor(360, 161), "list");
});

const GROUPS = ["Overdue", "Today", "Later", "No deadline"];

function adaptiveRows(count: number): TileRow[] {
  return Array.from({ length: count }, (_, i) => ({
    key: String(i),
    title: `task ${i}`,
    detail: "18:00",
    badges: ["High", "Hard"],
    assignees: ["OS", "AN"],
    group: GROUPS[Math.min(GROUPS.length - 1, Math.floor(i / 3))],
    button: { label: "done", action: "FM_DONE", data: { id: String(i) } },
  }));
}

function adaptiveModel(content: TileContent): TileModel {
  return buildTile({
    title: "Tasks",
    uri: "fm://tasks",
    snapshot: okSnapshot("w", {}),
    labels,
    adaptive: true,
    content: () => content,
    formatTime: () => "12:00",
  });
}

const COUNTS = [
  { key: "open", label: "open", value: 7 },
  { key: "overdue", label: "overdue", value: 2 },
];

function rowKeys(model: TileModel, size: string, index = 1): string[] {
  const { width, height } = launcherDp(size, index);
  return tileView(model, width, height).items.map((item) =>
    item.type === "row" ? item.row.key : item.key,
  );
}

test("2x1 shows only the counts", () => {
  const model = adaptiveModel({ rows: adaptiveRows(6), counts: COUNTS });
  const { width, height } = launcherDp("2x1");
  const view = tileView(model, width, height);
  assert.equal(view.layout, "count");
  assert.deepEqual(view.counts, COUNTS);
  assert.deepEqual(view.items, []);
  assert.equal(view.footer, false);
});

test("2x2 shows the counts and the next titles without buttons or badges", () => {
  const model = adaptiveModel({ rows: adaptiveRows(6), counts: COUNTS });
  for (const index of [0, 1]) {
    const { width, height } = launcherDp("2x2", index);
    const view = tileView(model, width, height);
    assert.equal(view.layout, "compact");
    assert.deepEqual(view.counts, COUNTS);
    assert.ok(view.items.length >= 1);
    assert.ok(view.items.every((item) => item.type === "row"));
    assert.equal(view.rowButtons, false);
    assert.equal(view.badges, false);
    assert.equal(view.assignees, false);
  }
});

test("4x1 shows the next task with its badges and done button", () => {
  const model = adaptiveModel({ rows: adaptiveRows(6), counts: COUNTS });
  const { width, height } = launcherDp("4x1");
  const view = tileView(model, width, height);
  assert.equal(view.layout, "row");
  assert.deepEqual(view.counts, []);
  assert.deepEqual(rowKeys(model, "4x1"), ["0"]);
  assert.equal(view.rowButtons, true);
  assert.equal(view.badges, true);
  assert.equal(view.footer, false);
});

test("4x2 lists rows with badges and buttons but no assignees or groups", () => {
  const model = adaptiveModel({ rows: adaptiveRows(6) });
  for (const index of [0, 1]) {
    const { width, height } = launcherDp("4x2", index);
    const view = tileView(model, width, height);
    assert.equal(view.layout, "list");
    assert.deepEqual(rowKeys(model, "4x2", index), ["0", "1", "2"]);
    assert.equal(view.assignees, false);
    assert.equal(view.badges, true);
    assert.equal(view.rowButtons, true);
  }
});

test("4x3 and 4x4 group the rows and show assignees", () => {
  const model = adaptiveModel({ rows: adaptiveRows(12) });
  const { width, height } = launcherDp("4x3", 0);
  const view = tileView(model, width, height);
  assert.equal(view.layout, "grouped");
  assert.equal(view.assignees, true);
  assert.deepEqual(rowKeys(model, "4x3", 0), ["group:Overdue", "0", "1", "2", "group:Today", "3", "4"]);
  assert.deepEqual(rowKeys(model, "4x4"), [
    "group:Overdue",
    "0",
    "1",
    "2",
    "group:Today",
    "3",
    "4",
    "5",
    "group:Later",
    "6",
    "7",
  ]);
});

test("tall sizes are not capped at five rows", () => {
  const model = adaptiveModel({ rows: adaptiveRows(20).map((row) => ({ ...row, group: undefined })) });
  const { width, height } = launcherDp("4x4");
  const keys = tileView(model, width, height + 300).items.map((item) => (item.type === "row" ? item.row.key : item.key));
  assert.ok(keys.length > 5, `${keys.length} rows`);
  assert.equal(keys.length, Math.floor((height + 300 - 64) / 45));
});

test("a narrow tile without counts still shows the first row", () => {
  const model = adaptiveModel({ rows: adaptiveRows(3) });
  assert.deepEqual(rowKeys(model, "2x1"), ["0"]);
});

test("counts alone are content, and a status keeps the retry button at every size", () => {
  const counted = adaptiveModel({ rows: [], counts: COUNTS });
  assert.equal(counted.status, null);
  const failed = buildTile({ ...options(errorSnapshot("w")), adaptive: true });
  for (const size of ["2x1", "4x1"]) {
    const { width, height } = launcherDp(size);
    assert.equal(tileView(failed, width, height).footer, true, size);
  }
});

test("badges and assignees are spoken, counts read as numbers", () => {
  assert.equal(
    rowLabel({ key: "1", title: "row", detail: "due", badges: ["High"], assignees: ["OS"] }),
    "row, due, High, OS",
  );
  assert.equal(countsLabel(COUNTS), "7 open, 2 overdue");
});
