import assert from "node:assert/strict";
import { test } from "node:test";

import { changedDifficulty } from "./difficulty.ts";

test("an untouched difficulty is left out of the update", () => {
  assert.equal(changedDifficulty("hard", "hard"), undefined);
  assert.equal(changedDifficulty("none", "none"), undefined);
});

test("a form without the picker never clears an existing difficulty", () => {
  assert.equal(changedDifficulty("medium", undefined), undefined);
});

test("a changed difficulty is sent", () => {
  assert.equal(changedDifficulty("none", "easy"), "easy");
  assert.equal(changedDifficulty("easy", "hard"), "hard");
});

test("choosing not set clears a difficulty", () => {
  assert.equal(changedDifficulty("hard", "none"), "none");
});
