import assert from "node:assert/strict";
import { test } from "node:test";

import { isTyping, taskShortcut, type KeyPress } from "./shortcutKeys.ts";

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  typing: false,
  modal: false,
  ...extra,
});

test("n opens a new task and d marks the open one done", () => {
  assert.equal(taskShortcut(press("n")), "new");
  assert.equal(taskShortcut(press("N")), "new");
  assert.equal(taskShortcut(press("d")), "done");
});

test("new and done never fire while typing", () => {
  assert.equal(taskShortcut(press("n", { typing: true })), undefined);
  assert.equal(taskShortcut(press("d", { typing: true })), undefined);
});

test("save and close fire while typing", () => {
  assert.equal(taskShortcut(press("Enter", { ctrlKey: true, typing: true })), "save");
  assert.equal(taskShortcut(press("Enter", { metaKey: true, typing: true })), "save");
  assert.equal(taskShortcut(press("Escape", { typing: true })), "close");
});

test("an open dialog keeps only save, and closes itself", () => {
  assert.equal(taskShortcut(press("Enter", { ctrlKey: true, modal: true })), "save");
  assert.equal(taskShortcut(press("Escape", { modal: true })), undefined);
  assert.equal(taskShortcut(press("n", { modal: true })), undefined);
  assert.equal(taskShortcut(press("d", { modal: true })), undefined);
});

test("browser and system chords are left alone", () => {
  assert.equal(taskShortcut(press("n", { ctrlKey: true })), undefined);
  assert.equal(taskShortcut(press("d", { metaKey: true })), undefined);
  assert.equal(taskShortcut(press("n", { altKey: true })), undefined);
  assert.equal(taskShortcut(press("N", { shiftKey: true })), undefined);
  assert.equal(taskShortcut(press("Enter")), undefined);
  assert.equal(taskShortcut(press("Enter", { ctrlKey: true, altKey: true })), undefined);
});

test("fields and editable text count as typing", () => {
  assert.equal(isTyping({ tagName: "INPUT" }), true);
  assert.equal(isTyping({ tagName: "textarea" }), true);
  assert.equal(isTyping({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTyping({ tagName: "BUTTON" }), false);
  assert.equal(isTyping(null), false);
});
