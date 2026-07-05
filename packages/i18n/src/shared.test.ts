import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { en } from "./catalog/en.ts";
import { uk } from "./catalog/uk.ts";
import { withShared } from "./shared.ts";

const labels = readFileSync(new URL("../../ui/src/labels.tsx", import.meta.url), "utf8");
const defaults = [...labels.matchAll(/^ {2}"([\w.]+)": "([^"]*)",$/gm)].map(
  ([, key, value]) => [key as keyof typeof en, value] as const,
);

test("every built-in @fm/ui label is in the shared catalog with the same English text", () => {
  assert.ok(defaults.length > 0);
  for (const [key, value] of defaults) {
    const leaf = en[key];
    assert.equal(typeof leaf === "object" ? leaf.other : leaf, value, key);
    assert.ok(uk[key], key);
  }
});

test("an app reads shared words and its own, and its own win", () => {
  const merged = withShared({
    en: { "own.title": "Mine", "common.save": "Keep it" },
    uk: { "own.title": "Моє", "common.save": "Залишити" },
  });

  assert.equal(merged.en["own.title"], "Mine");
  assert.equal(merged.en["common.save"], "Keep it");
  assert.equal(merged.uk["common.save"], "Залишити");
  assert.equal(merged.en["common.cancel"], en["common.cancel"]);
  assert.equal(merged.uk["common.cancel"], uk["common.cancel"]);
});
