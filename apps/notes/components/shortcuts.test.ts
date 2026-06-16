import assert from "node:assert/strict";
import { test } from "node:test";

import { desktopCommand, isApplePlatform, shortcutLabel } from "./shortcuts.ts";

test("Apple platforms show the command key", () => {
  for (const platform of ["MacIntel", "macOS", "iPhone", "iPad"]) assert.equal(isApplePlatform(platform), true, platform);
  assert.equal(shortcutLabel("K", true), "⌘K");
});

test("Linux and Windows show Ctrl", () => {
  for (const platform of ["Linux x86_64", "Linux", "Win32", "Windows", ""]) assert.equal(isApplePlatform(platform), false, platform);
  assert.equal(shortcutLabel("K", false), "Ctrl+K");
  assert.equal(shortcutLabel("⏎", false), "Ctrl+⏎");
});

const press = (code: string, extra: Partial<Parameters<typeof desktopCommand>[0]> = {}) => ({
  code,
  key: "",
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

test("desktop shortcuts are matched by key position, so a Ukrainian layout works", () => {
  assert.equal(desktopCommand(press("KeyK", { key: "л" })), "palette");
  assert.equal(desktopCommand(press("KeyN", { key: "т" })), "newNote");
  assert.equal(desktopCommand(press("Period", { key: "ю" })), "focus");
  assert.equal(desktopCommand(press("Slash", { key: "." })), "shortcuts");
  assert.equal(desktopCommand(press("KeyK", { ctrlKey: false, metaKey: true })), "palette");
});

test("other combinations are left to the editor and the browser", () => {
  assert.equal(desktopCommand(press("KeyB")), null);
  assert.equal(desktopCommand(press("KeyK", { ctrlKey: false })), null);
  assert.equal(desktopCommand(press("KeyK", { shiftKey: true })), null);
  assert.equal(desktopCommand(press("KeyK", { altKey: true })), null);
  assert.equal(desktopCommand(press("", { key: "Escape", ctrlKey: false })), "leaveFocus");
  assert.equal(desktopCommand(press("", { key: "Escape", ctrlKey: true })), null);
});
