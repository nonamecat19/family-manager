import assert from "node:assert/strict";
import { test } from "node:test";

import { BlockType, type Block } from "@fm/sdk/notes/v1/notes_pb";

import { makeBlock } from "./blocks.ts";
import { backspaceEdit, insertEdit, textEdit } from "./editing.ts";

const plain = (text: string) => ({ text, marks: [] });
const block = (text: string, type: BlockType = BlockType.PARAGRAPH, extra: Partial<Omit<Block, "$typeName">> = {}) => makeBlock({ text, type, ...extra });
const shape = (blocks: readonly Block[]) => blocks.map((b) => [b.type, b.text]);

test("Enter inside a bullet keeps the kind and puts the caret at the start of the new bullet", () => {
  const result = textEdit([block("milk bread", BlockType.BULLET)], 0, plain("milk\n bread"), { start: 5, end: 5 });
  assert.ok(result);
  assert.deepEqual(shape(result.blocks), [
    [BlockType.BULLET, "milk"],
    [BlockType.BULLET, " bread"],
  ]);
  assert.deepEqual(result.focus, { index: 1, offset: 0 });
});

test("a three-line paste makes three blocks and leaves the caret after the pasted text", () => {
  const result = textEdit([block("")], 0, plain("one\ntwo\nthree"), { start: 13, end: 13 });
  assert.ok(result);
  assert.deepEqual(shape(result.blocks), [
    [BlockType.PARAGRAPH, "one"],
    [BlockType.PARAGRAPH, "two"],
    [BlockType.PARAGRAPH, "three"],
  ]);
  assert.deepEqual(result.focus, { index: 2, offset: 5 });
});

test("Enter in a numbered item carries the numbering and in a heading starts a paragraph", () => {
  const numbered = textEdit([block("a", BlockType.NUMBERED)], 0, plain("a\n"), { start: 2, end: 2 });
  assert.deepEqual(shape(numbered!.blocks), [
    [BlockType.NUMBERED, "a"],
    [BlockType.NUMBERED, ""],
  ]);
  const heading = textEdit([block("Title", BlockType.HEADING, { level: 2 })], 0, plain("Title\n"), { start: 6, end: 6 });
  assert.deepEqual(shape(heading!.blocks), [
    [BlockType.HEADING, "Title"],
    [BlockType.PARAGRAPH, ""],
  ]);
});

test("every Markdown prefix turns a paragraph into its block kind and puts the caret at the end", () => {
  const cases: [string, BlockType, number?][] = [
    ["# x", BlockType.HEADING, 1],
    ["## x", BlockType.HEADING, 2],
    ["### x", BlockType.HEADING, 3],
    ["[] x", BlockType.TODO],
    ["[ ] x", BlockType.TODO],
    ["- x", BlockType.BULLET],
    ["* x", BlockType.BULLET],
    ["1. x", BlockType.NUMBERED],
    ["> x", BlockType.QUOTE],
  ];
  for (const [typed, type, level] of cases) {
    const result = textEdit([block("")], 0, plain(typed), { start: typed.length, end: typed.length });
    assert.ok(result, typed);
    assert.equal(result.blocks[0]?.type, type, typed);
    assert.equal(result.blocks[0]?.text, "x", typed);
    if (level !== undefined) assert.equal(result.blocks[0]?.level, level, typed);
    assert.deepEqual(result.focus, { index: 0, offset: 1 }, typed);
  }
});

test("a prefix typed inside a list item stays as text, and plain typing asks for no focus move", () => {
  const result = textEdit([block("", BlockType.BULLET)], 0, plain("- x"), { start: 3, end: 3 });
  assert.deepEqual(shape(result!.blocks), [[BlockType.BULLET, "- x"]]);
  assert.equal(result!.focus, undefined);
});

test("Backspace at the start of a checklist item first turns it into a paragraph", () => {
  const result = backspaceEdit([block("a"), block("b", BlockType.TODO, { checked: true })], 1);
  assert.deepEqual(shape(result.blocks), [
    [BlockType.PARAGRAPH, "a"],
    [BlockType.PARAGRAPH, "b"],
  ]);
  assert.equal(result.blocks[1]?.checked, false);
  assert.deepEqual(result.focus, { index: 1, offset: 0 });
});

test("Backspace joins paragraphs at the join point but never into a divider", () => {
  const joined = backspaceEdit([block("one"), block("two")], 1);
  assert.deepEqual(shape(joined.blocks), [[BlockType.PARAGRAPH, "onetwo"]]);
  assert.deepEqual(joined.focus, { index: 0, offset: 3 });
  const blocked = backspaceEdit([block("", BlockType.DIVIDER), block("two")], 1);
  assert.equal(blocked.blocks.length, 2);
  assert.deepEqual(blocked.focus, { index: 1, offset: 0 });
});

test("inserting a block focuses its start", () => {
  const result = insertEdit([block("a"), block("b")], 0);
  assert.deepEqual(shape(result.blocks), [
    [BlockType.PARAGRAPH, "a"],
    [BlockType.PARAGRAPH, ""],
    [BlockType.PARAGRAPH, "b"],
  ]);
  assert.deepEqual(result.focus, { index: 1, offset: 0 });
});
