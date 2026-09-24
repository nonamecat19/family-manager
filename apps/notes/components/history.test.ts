import assert from "node:assert/strict";
import { test } from "node:test";

import { compareLines, trashDaysLeft } from "./history.ts";

const line = (id: string, text: string, type = 1, checked = false) => ({ id, text, type, checked });

test("lines are compared by block, keeping the order of both", () => {
  const version = [line("a", "one"), line("b", "two"), line("c", "milk", 3)];
  const current = [line("x", "new top"), line("a", "one"), line("c", "milk", 3, true), line("y", "tail")];
  assert.deepEqual(
    compareLines(version, current).map((entry) => `${entry.change}:${entry.text}`),
    ["added:new top", "same:one", "removed:two", "changed:☐ milk", "added:tail"],
  );
});

test("empty lines are not shown", () => {
  assert.deepEqual(compareLines([line("a", "")], [line("a", "")]), []);
});

test("days left in the trash are counted up to the next whole day", () => {
  const now = Date.UTC(2026, 11, 8);
  const day = 24 * 60 * 60 * 1000;
  assert.equal(trashDaysLeft(new Date(now), now), 30);
  assert.equal(trashDaysLeft(new Date(now - 29.5 * day), now), 1);
  assert.equal(trashDaysLeft(new Date(now - 40 * day), now), 0);
  assert.equal(trashDaysLeft(null, now), 30);
});
