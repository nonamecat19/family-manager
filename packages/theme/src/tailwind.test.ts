import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { colors } from "./roles.ts";
import { presetFiles, renderPreset } from "./tailwind.ts";

for (const [file, build] of Object.entries(presetFiles)) {
  test(`${file} is up to date with the tokens (run "just theme-presets")`, () => {
    const onDisk = readFileSync(new URL(`../../config/${file}`, import.meta.url), "utf8");
    assert.equal(onDisk, renderPreset(build()));
  });
}

test("the launcher icon ground stays the terracotta of the icon artwork", () => {
  assert.equal(colors.launcher, "#c67139");
});

test("money roles are distinct organic colours", () => {
  assert.equal(new Set([colors.income, colors.expense, colors.transfer]).size, 3);
});
