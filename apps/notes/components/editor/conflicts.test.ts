import assert from "node:assert/strict";
import { test } from "node:test";

import type { Block } from "@fm/sdk/notes/v1/notes_pb";

import { resolveConflict } from "./conflicts.ts";

function block(id: string, text: string, extra: Partial<Block> = {}): Block {
  return {
    id,
    text,
    type: 1,
    checked: false,
    level: 0,
    imageUrl: "",
    language: "",
    revision: 1,
    conflictOfBlockId: "",
    conflictAuthorUserId: "",
    conflictOfTitle: false,
    ...extra,
  } as Block;
}

const pair = [block("a", "theirs"), block("c", "mine", { conflictOfBlockId: "a" }), block("z", "rest")];
const fresh = () => "n";
const texts = (blocks: Block[]) => blocks.map((entry) => `${entry.id}:${entry.text}`);

test("keeping the copy moves its text onto the original line", () => {
  assert.deepEqual(texts(resolveConflict(pair, 1, "this", fresh).blocks), ["a:mine", "z:rest"]);
});

test("keeping the other removes only the copy", () => {
  assert.deepEqual(texts(resolveConflict(pair, 1, "other", fresh).blocks), ["a:theirs", "z:rest"]);
});

test("keeping both turns the copy into an ordinary new line", () => {
  const { blocks } = resolveConflict(pair, 1, "both", fresh);
  assert.deepEqual(texts(blocks), ["a:theirs", "n:mine", "z:rest"]);
  assert.equal(blocks[1]?.conflictOfBlockId, "");
});

test("keeping a copy whose original is gone keeps the text", () => {
  const { blocks } = resolveConflict([block("c", "mine", { conflictOfBlockId: "a" })], 0, "this", fresh);
  assert.deepEqual(texts(blocks), ["n:mine"]);
});

test("keeping a title copy renames the note", () => {
  const resolved = resolveConflict([block("t", "Plan B", { conflictOfTitle: true })], 0, "this", fresh);
  assert.equal(resolved.title, "Plan B");
  assert.deepEqual(resolved.blocks, []);
});

test("an ordinary line is left alone", () => {
  assert.deepEqual(texts(resolveConflict(pair, 0, "other", fresh).blocks), texts(pair));
});
