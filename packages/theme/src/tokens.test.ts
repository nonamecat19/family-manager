import assert from "node:assert/strict";
import { test } from "node:test";

import { colors, spacing, radius } from "./tokens.ts";
import { categoryColor, darkScheme, lightScheme, schemeFor } from "./scheme.ts";
import { readThemeVariables } from "./themeCss.ts";

const theme = readThemeVariables("tailwind.theme.css");
const themeKey = (key: string) => key.replaceAll(".", "_");

test("colour tokens match the tailwind theme", () => {
  assert.equal(theme["--color-primary"], colors.primary);
  assert.equal(theme["--color-primary-fg"], colors.primaryFg);
  assert.equal(theme["--color-primary-muted"], colors.primaryMuted);

  assert.equal(theme["--color-income"], colors.income);
  assert.equal(theme["--color-expense"], colors.expense);
  assert.equal(theme["--color-transfer"], colors.transfer);

  assert.equal(theme["--color-bg"], colors.bg);
  assert.equal(theme["--color-surface"], colors.surface);
  assert.equal(theme["--color-border"], colors.border);
  assert.equal(theme["--color-fg"], colors.fg);
  assert.equal(theme["--color-muted"], colors.muted);

  assert.equal(theme["--color-bg-dark"], colors.bgDark);
  assert.equal(theme["--color-surface-dark"], colors.surfaceDark);
  assert.equal(theme["--color-border-dark"], colors.borderDark);
  assert.equal(theme["--color-fg-dark"], colors.fgDark);
  assert.equal(theme["--color-muted-dark"], colors.mutedDark);
});

test("spacing and radius tokens match the tailwind theme", () => {
  for (const [key, value] of Object.entries(spacing)) {
    assert.equal(theme[`--spacing-${themeKey(key)}`], `${value}px`, `spacing.${key}`);
  }
  for (const [key, value] of Object.entries(radius)) {
    const expected = key === "full" ? "9999px" : `${value}px`;
    assert.equal(theme[`--radius-${themeKey(key)}`], expected, `radius.${key}`);
  }
});

test("schemeFor picks dark only for dark", () => {
  assert.equal(schemeFor("dark"), darkScheme);
  assert.equal(schemeFor("light"), lightScheme);
  assert.equal(schemeFor(null), lightScheme);
  assert.equal(schemeFor(undefined), lightScheme);
});

test("income and expense keep their colours in both schemes", () => {
  assert.equal(lightScheme.income, darkScheme.income);
  assert.equal(lightScheme.expense, darkScheme.expense);
});

test("categoryColor prefers the category's own colour", () => {
  assert.equal(categoryColor("#123456", 0, ["#aaaaaa"]), "#123456");
  assert.equal(categoryColor("", 1, ["#aaaaaa", "#bbbbbb"]), "#bbbbbb");
  assert.equal(categoryColor(undefined, 3, ["#aaaaaa", "#bbbbbb"]), "#bbbbbb");
  assert.equal(categoryColor(undefined, 0, []), colors.muted);
});
