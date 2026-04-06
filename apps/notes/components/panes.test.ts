import assert from "node:assert/strict";
import { test } from "node:test";

import { compactToolbar, fitPanes, noteColumn } from "./panes.ts";

test("below 1024 there are no panes", () => {
  assert.deepEqual(fitPanes(1023, true, false, "comments"), { desktop: false, rail: false, list: false, panel: "none", focus: false });
});

test("lists show the rail and the list, never a side panel", () => {
  assert.deepEqual(fitPanes(1024, false, true, "history"), { desktop: true, rail: true, list: true, panel: "none", focus: false });
});

test("a note shows the list until a side panel is opened, and the panel wins at 1024", () => {
  assert.deepEqual(fitPanes(1024, true, false, "none"), { desktop: true, rail: true, list: true, panel: "none", focus: false });
  assert.deepEqual(fitPanes(1024, true, false, "comments"), { desktop: true, rail: true, list: false, panel: "comments", focus: false });
  assert.deepEqual(fitPanes(1400, true, false, "history"), { desktop: true, rail: true, list: true, panel: "history", focus: false });
});

test("focus mode leaves only the note", () => {
  assert.deepEqual(fitPanes(1600, true, true, "comments"), { desktop: true, rail: false, list: false, panel: "none", focus: true });
});

test("at 1024 with the list shown the note column is too narrow for the full toolbar", () => {
  const fit = fitPanes(1024, true, false, "none");
  assert.equal(noteColumn(1024, fit), 466);
  assert.equal(compactToolbar(1024, fit), true);
  assert.equal(compactToolbar(1024, fitPanes(1024, true, false, "comments")), true);
});

test("the default 1240 window with the list folds the toolbar too, since Ukrainian needs 880 px to show the title", () => {
  assert.equal(noteColumn(1240, fitPanes(1240, true, false, "none")), 682);
  assert.equal(compactToolbar(1240, fitPanes(1240, true, false, "none")), true);
  assert.equal(compactToolbar(1600, fitPanes(1600, true, false, "history")), true);
});

test("a wide window and focus mode keep the full toolbar", () => {
  assert.equal(compactToolbar(1440, fitPanes(1440, true, false, "none")), false);
  assert.equal(compactToolbar(1720, fitPanes(1720, true, false, "history")), false);
  assert.equal(compactToolbar(1024, fitPanes(1024, true, true, "none")), false);
});
