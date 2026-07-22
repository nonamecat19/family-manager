import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalog/en.ts";
import { uk } from "./catalog/uk.ts";
import { withShared } from "./shared.ts";

test("an app reads shared words and its own, and its own win", () => {
  const merged = withShared({
    en: { "own.title": "Mine", "common.save": "Keep it" },
    uk: { "own.title": "Моє", "common.save": "Залишити" },
  });

  assert.equal(merged.en["own.title"], "Mine");
  assert.equal(merged.en["common.save"], "Keep it");
  assert.equal(merged.uk["common.save"], "Залишити");
  assert.equal(merged.en["common.delete"], en["common.delete"]);
  assert.equal(merged.uk["common.delete"], uk["common.delete"]);
});
