import assert from "node:assert/strict";
import { test } from "node:test";

import { newNoteTitle } from "./newNote.ts";

test("a new note without a title gets the fallback, so the server does not refuse it", () => {
  assert.equal(newNoteTitle("", "Untitled note"), "Untitled note");
  assert.equal(newNoteTitle("   ", "Untitled note"), "Untitled note");
});

test("a typed title is kept", () => {
  assert.equal(newNoteTitle(" Groceries ", "Untitled note"), "Groceries");
});
