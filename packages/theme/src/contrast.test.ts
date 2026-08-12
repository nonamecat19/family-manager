import assert from "node:assert/strict";
import { test } from "node:test";

import { AA_TEXT_CONTRAST, contrastRatio, textPairs } from "./contrast.ts";
import { organicDarkTheme } from "./dark.ts";
import type { Theme } from "./theme.ts";
import { organicTheme } from "./themes.ts";

function failing(theme: Theme): string[] {
  return textPairs(theme)
    .filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_TEXT_CONTRAST)
    .map((pair) => pair.name);
}

test("contrast ratio runs from 1 to 21 whichever colour comes first", () => {
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#ffffff", "#000000"), 21);
});

test("light theme: only the recorded pairs are below AA", () => {
  assert.deepEqual(failing(organicTheme), [
    "muted on bg",
    "muted on surface",
    "accent on bg",
    "accent on surface",
    "accentFg on accent",
  ]);
});

test("dark theme: every pair meets AA", () => {
  assert.deepEqual(failing(organicDarkTheme), []);
});

test("accent text drawn with accent 700 meets AA in both themes", () => {
  for (const theme of [organicTheme, organicDarkTheme]) {
    for (const bg of [theme.bg, theme.surface]) {
      assert.ok(contrastRatio(theme.accent[700], bg) >= AA_TEXT_CONTRAST, `${theme.scheme}: ${theme.accent[700]} on ${bg}`);
    }
  }
});
