import assert from "node:assert/strict";
import { test } from "node:test";

import { fitPanes } from "./panes.ts";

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
