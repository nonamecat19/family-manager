import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { organicTheme, themes } from "./themes.ts";
import type { Theme } from "./theme.ts";
import { readThemeVariables } from "./themeCss.ts";

const RAMP_STEPS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;
const COLOR_ROLES = ["bg", "surface", "text", "muted", "divider", "scrim", "accentSoft", "income", "expense", "transfer", "danger", "accentFg", "dangerFg"] as const;

for (const [name, theme] of Object.entries(themes) as [string, Theme][]) {
  test(`${name}: every colour role is a non-empty value`, () => {
    for (const role of COLOR_ROLES) {
      assert.equal(typeof theme[role], "string", role);
      assert.notEqual(theme[role], "", role);
    }
  });

  test(`${name}: the ramps are complete`, () => {
    for (const step of RAMP_STEPS) {
      assert.equal(typeof theme.neutral[step], "string", `neutral.${step}`);
      assert.equal(typeof theme.accent[step], "string", `accent.${step}`);
      assert.equal(typeof theme.accent2[step], "string", `accent2.${step}`);
    }
    assert.equal(typeof theme.accent.DEFAULT, "string");
    assert.equal(typeof theme.accent2.DEFAULT, "string");
  });

  test(`${name}: the three radius steps ascend`, () => {
    const { sm, md, lg } = theme.radius;
    assert.ok(sm > 0, "sm must be a real corner");
    assert.ok(md > sm, `md (${md}) must exceed sm (${sm})`);
    assert.ok(lg > md, `lg (${lg}) must exceed md (${md})`);
  });

  test(`${name}: its own name and scheme are declared`, () => {
    assert.equal(theme.name, name);
    assert.ok(theme.scheme === "dark" || theme.scheme === "light");
  });
}

test("the organic theme matches the organic tailwind theme", () => {
  const theme = readThemeVariables("organic.theme.css");
  const ramp = (name: string) =>
    Object.fromEntries(
      Object.entries(theme)
        .filter(([key]) => key.startsWith(`--color-${name}-`) && /-\d+$/.test(key))
        .map(([key, value]) => [key.slice(`--color-${name}-`.length), value]),
    );

  assert.deepEqual(ramp("neutral"), { ...organicTheme.neutral });
  assert.deepEqual({ ...ramp("accent"), DEFAULT: theme["--color-accent"] }, { ...organicTheme.accent });
  assert.deepEqual({ ...ramp("accent2"), DEFAULT: theme["--color-accent2"] }, { ...organicTheme.accent2 });
  assert.equal(theme["--color-bg"], organicTheme.bg);
  assert.equal(theme["--color-surface"], organicTheme.surface);
  assert.equal(theme["--color-fg"], organicTheme.text);
  assert.equal(theme["--color-muted"], organicTheme.muted);
  assert.equal(theme["--color-divider"], organicTheme.divider);
  assert.equal(theme["--color-primary-fg"], organicTheme.accentFg);
  assert.equal(theme["--color-error"], organicTheme.danger);
  assert.equal(theme["--color-expense"], organicTheme.danger);

  assert.deepEqual(
    Object.fromEntries(Object.entries(theme).filter(([key]) => key.startsWith("--radius-"))),
    {
      "--radius-xl": `${organicTheme.radius.sm}px`,
      "--radius-2xl": `${organicTheme.radius.md}px`,
      "--radius-3xl": `${organicTheme.radius.lg}px`,
    },
  );
});

for (const app of ["finance", "notes", "recipes"]) test(`the ${app} app composes the organic theme instead of restating the palette`, () => {
  const css = readFileSync(new URL(`../../../apps/${app}/global.css`, import.meta.url), "utf8");
  assert.match(css, /^@import "@fm\/config\/theme\.css";$/m, `${app} must pull the organic palette in through @fm/config/theme.css`);
  assert.doesNotMatch(css, /--color-/, "the palette must not be restated in the app stylesheet");
  assert.doesNotMatch(css, /@theme/, "the theme must not be restated in the app stylesheet");
});

test("the organic theme declares its input treatment", () => {
  assert.equal(organicTheme.fieldStyle, "filled");
});

test("the organic theme uses sentence-case labels", () => {
  assert.equal(organicTheme.labelCase, "sentence");
});

test("fonts are absent from the base theme; apps add them through appTheme", () => {
  assert.equal(organicTheme.fonts, undefined);
});
