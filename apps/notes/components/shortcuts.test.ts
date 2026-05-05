import assert from "node:assert/strict";
import { test } from "node:test";

import { isApplePlatform, shortcutLabel } from "./shortcuts.ts";

test("Apple platforms show the command key", () => {
  for (const platform of ["MacIntel", "macOS", "iPhone", "iPad"]) assert.equal(isApplePlatform(platform), true, platform);
  assert.equal(shortcutLabel("K", true), "⌘K");
});

test("Linux and Windows show Ctrl", () => {
  for (const platform of ["Linux x86_64", "Linux", "Win32", "Windows", ""]) assert.equal(isApplePlatform(platform), false, platform);
  assert.equal(shortcutLabel("K", false), "Ctrl+K");
  assert.equal(shortcutLabel("⏎", false), "Ctrl+⏎");
});
