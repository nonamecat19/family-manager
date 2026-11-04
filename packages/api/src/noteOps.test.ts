import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { BlockSchema, NoteSchema, type Block } from "@fm/sdk/notes/v1/notes_pb";

import { applyOps, createdNote, diffNote, mergeNote, type NoteSnapshot } from "./noteOps.ts";

function block(id: string, text: string, revision = 1): Block {
  return create(BlockSchema, { id, type: 1, text, revision });
}

function note(...blocks: Block[]): NoteSnapshot {
  return { title: "T", titleRevision: 0, blocks };
}

function ids(): () => string {
  let next = 0;
  return () => `op${++next}`;
}

const texts = (snapshot: NoteSnapshot) => snapshot.blocks.map((entry) => entry.text);

test("every reorder of five lines is reproduced by the operations", () => {
  const letters = ["a", "b", "c", "d", "e"];
  const orders = (rest: string[]): string[][] =>
    rest.length === 0
      ? [[]]
      : rest.flatMap((head) => orders(rest.filter((other) => other !== head)).map((tail) => [head, ...tail]));
  const base = note(...letters.map((letter) => block(letter, letter)));
  for (const order of orders(letters)) {
    const draft = note(...order.map((letter) => block(letter, letter)));
    assert.deepEqual(texts(applyOps(base, diffNote(base, draft, ids()))), order);
  }
});

test("an operation carries the revision the edit was made against", () => {
  const base = note(block("a", "one", 7), block("b", "two", 9));
  const [update, remove] = diffNote(base, note(block("a", "uno", 7)), ids());
  assert.equal(update?.op.case, "updateBlock");
  assert.equal(update?.op.case === "updateBlock" && update.op.value.baseRevision, 7);
  assert.equal(remove?.op.case, "deleteBlock");
  assert.equal(remove?.op.case === "deleteBlock" && remove.op.value.baseRevision, 9);
});

test("a line changed on both sides keeps the local text on its old revision", () => {
  const base = note(block("a", "old", 1));
  const merged = mergeNote(base, note(block("a", "mine", 1)), note(block("a", "theirs", 2)));
  assert.deepEqual(texts(merged.draft), ["mine"]);
  assert.deepEqual(texts(merged.base), ["old"]);
  assert.equal(merged.base.blocks[0]?.revision, 1);
});

test("remote changes arrive around local ones", () => {
  const base = note(block("a", "a"), block("b", "b"));
  const local = note(block("a", "a"), block("x", "mine", 0), block("b", "b"));
  const remote = note(block("y", "theirs", 3), block("a", "a!", 4), block("b", "b"));
  assert.deepEqual(texts(mergeNote(base, local, remote).draft), ["theirs", "a!", "mine", "b"]);
});

test("a create answer without the new note is an error, not a delivery", () => {
  assert.throws(() => createdNote({}), /without the new note/);
  assert.throws(() => createdNote({ note: create(NoteSchema, { id: "" }) }), /without the new note/);
  assert.equal(createdNote({ note: create(NoteSchema, { id: "n1" }) }).id, "n1");
});
