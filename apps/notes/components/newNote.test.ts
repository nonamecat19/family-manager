import assert from "node:assert/strict";
import { test } from "node:test";

import { newNoteTitle, splitTitle } from "./newNote.ts";

test("a new note without a title gets the fallback, so the server does not refuse it", () => {
  assert.equal(newNoteTitle("", "Untitled note"), "Untitled note");
  assert.equal(newNoteTitle("   ", "Untitled note"), "Untitled note");
});

test("a typed title is kept", () => {
  assert.equal(newNoteTitle(" Groceries ", "Untitled note"), "Groceries");
});

test("a title over the limit is cut and the whole of it is kept for the body", () => {
  assert.deepEqual(splitTitle(" short ", 5), { title: "short", rest: "" });
  assert.deepEqual(splitTitle("привіт усім", 6), { title: "привіт", rest: "привіт усім" });
});
