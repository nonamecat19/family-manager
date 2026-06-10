import assert from "node:assert/strict";
import { test } from "node:test";

import { errorSnapshot, okSnapshot, signedOutSnapshot } from "./snapshot.ts";
import {
  buildTile,
  REFRESH_CLICK_ACTION,
  rowLabel,
  rowsForHeight,
  tileLabel,
  type TileLabels,
  type TileOptions,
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
