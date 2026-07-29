import assert from "node:assert/strict";
import { test } from "node:test";

import { onceSaved } from "./leaving.ts";

test("an action that leaves the note waits for the save", async () => {
  const done: string[] = [];
  await onceSaved(
    () => Promise.resolve(),
    () => done.push("act"),
    () => done.push("refuse"),
  );
  assert.deepEqual(done, ["act"]);
});

test("a failed save refuses the action", async () => {
  const done: string[] = [];
  await onceSaved(
    () => Promise.reject(new Error("offline")),
    () => done.push("act"),
    () => done.push("refuse"),
  );
  assert.deepEqual(done, ["refuse"]);
});
