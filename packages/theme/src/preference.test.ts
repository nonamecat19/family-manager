import assert from "node:assert/strict";
import { test } from "node:test";

import { organicDarkTheme } from "./dark.ts";
import { inScheme, resolveScheme } from "./preference.ts";
import type { Theme } from "./theme.ts";
import { organicTheme } from "./themes.ts";

test("an explicit preference ignores the system scheme", () => {
  assert.equal(resolveScheme("light", "dark"), "light");
  assert.equal(resolveScheme("dark", "light"), "dark");
});

test("follow-system takes the system scheme and falls back to light", () => {
  assert.equal(resolveScheme("system", "dark"), "dark");
  assert.equal(resolveScheme("system", "light"), "light");
  assert.equal(resolveScheme("system", "unspecified"), "light");
  assert.equal(resolveScheme("system", null), "light");
});

test("a theme already in the scheme is returned untouched", () => {
  assert.equal(inScheme(organicTheme, "light"), organicTheme);
  assert.equal(inScheme(organicDarkTheme, "dark"), organicDarkTheme);
});

test("switching schemes swaps colours and keeps what the app chose", () => {
  const app: Theme = { ...organicTheme, fieldStyle: "underline", fonts: { body: "Body" } };
  const dark = inScheme(app, "dark");
  assert.deepEqual(dark, { ...organicDarkTheme, fieldStyle: "underline", fonts: { body: "Body" } });
  assert.deepEqual(inScheme(dark, "light"), app);
});
