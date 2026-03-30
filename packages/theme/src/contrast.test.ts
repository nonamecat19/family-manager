import assert from "node:assert/strict";
import { test } from "node:test";

import { AA_NON_TEXT_CONTRAST, AA_TEXT_CONTRAST, actionPairs, controlPairs, fieldTextPairs, contrastRatio, over, ringPairs, seriesPairs, textPairs } from "./contrast.ts";
import { organicDarkTheme } from "./dark.ts";
import { chartSeries } from "./roles.ts";
import { darkScheme, lightScheme } from "./scheme.ts";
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

test("light theme: every pair meets AA", () => {
  assert.deepEqual(failing(organicTheme), []);
});

test("light scheme roles used by the tailwind presets meet AA", () => {
  const { bg, surface, muted, primary, primaryFg } = lightScheme;
  const pairs = [
    [muted, bg],
    [muted, surface],
    [primary, bg],
    [primary, surface],
    [primaryFg, primary],
  ] as const;
  for (const [fg, ground] of pairs) {
    assert.ok(contrastRatio(fg, ground) >= AA_TEXT_CONTRAST, `${fg} on ${ground}`);
  }
});

test("the light accent and the primary role are the same colour", () => {
  assert.equal(organicTheme.accent.DEFAULT, lightScheme.primary);
});

test("raising the light tokens leaves dark and the chart series as they were", () => {
  const { muted, accent } = organicDarkTheme;
  assert.deepEqual([muted, accent.DEFAULT, darkScheme.primary], ["#c0b6a5", "#f6a06b", "#c67139"]);
  assert.equal(chartSeries[0], "#c67139");
  assert.equal(new Set(chartSeries).size, chartSeries.length);
});

test("dark theme: every pair meets AA", () => {
  assert.deepEqual(failing(organicDarkTheme), []);
});

test("dark: neutral 600 text meets AA on every ground it is drawn on", () => {
  const { neutral, bg, surface } = organicDarkTheme;
  for (const ground of [bg, surface, neutral[200]]) {
    assert.ok(contrastRatio(neutral[600], ground) >= AA_TEXT_CONTRAST, `${neutral[600]} on ${ground}`);
  }
});

test("accent text drawn with accent 700 meets AA in both themes", () => {
  for (const theme of [organicTheme, organicDarkTheme]) {
    for (const bg of [theme.bg, theme.surface]) {
      assert.ok(contrastRatio(theme.accent[700], bg) >= AA_TEXT_CONTRAST, `${theme.scheme}: ${theme.accent[700]} on ${bg}`);
    }
  }
});

for (const [scheme, theme] of [["light", organicTheme], ["dark", organicDarkTheme]] as const) {
  test(`${scheme}: action labels meet AA at rest, hovered and pressed`, () => {
    const failing = actionPairs(theme).filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_TEXT_CONTRAST);
    assert.deepEqual(failing.map((pair) => `${pair.name} ${contrastRatio(pair.fg, pair.bg).toFixed(2)}`), []);
  });

  test(`${scheme}: form control marks stand out 3:1 and field text meets AA`, () => {
    const marks = controlPairs(theme).filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_NON_TEXT_CONTRAST);
    const words = fieldTextPairs(theme).filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_TEXT_CONTRAST);
    assert.deepEqual([...marks, ...words].map((pair) => `${pair.name} ${contrastRatio(pair.fg, pair.bg).toFixed(2)}`), []);
  });

  test(`${scheme}: every chart series colour stands out 3:1 from every ground and the colours differ`, () => {
    const failing = seriesPairs(theme).filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_NON_TEXT_CONTRAST);
    assert.deepEqual(failing.map((pair) => `${pair.name} ${contrastRatio(pair.fg, pair.bg).toFixed(2)}`), []);
    assert.equal(theme.series.length, 8);
    assert.equal(new Set(theme.series).size, theme.series.length);
  });

  test(`${scheme}: the focus ring stands out 3:1 from every ground`, () => {
    const failing = ringPairs(theme).filter((pair) => contrastRatio(pair.fg, pair.bg) < AA_NON_TEXT_CONTRAST);
    assert.deepEqual(failing.map((pair) => `${pair.name} ${contrastRatio(pair.fg, pair.bg).toFixed(2)}`), []);
  });
}

test("a state layer blends towards its colour by its opacity", () => {
  assert.equal(over("#000000", 0.5, "#ffffff"), "#808080");
  assert.equal(over("#ffffff", 0, "#123456"), "#123456");
});
