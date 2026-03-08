import assert from "node:assert/strict";
import { test } from "node:test";

import { BlockType, MarkType, type Block } from "@fm/sdk/notes/v1/notes_pb";

import { applyMarkdownPrefix, makeBlock, mergeBackwards, richOf, setType, splitAt, splitLines, withRich } from "./blocks.ts";

type Span = [number, number, number, string?];

function rich(text: string, spans: Span[] = [], type: BlockType = BlockType.PARAGRAPH): Block {
  return withRich(makeBlock({ type }), {
    text,
    marks: spans.map(([kind, start, end, url = ""]) => ({ type: kind, start, end, url })),
  });
}

const spans = (block: Block | undefined): Span[] =>
  (block?.formatting?.marks ?? []).map((mark) => (mark.url ? [mark.type, mark.start, mark.end, mark.url] : [mark.type, mark.start, mark.end]));

test("splitting a block cuts a mark that crosses the caret and moves the rest to the new block", () => {
  const block = rich("hello world", [[MarkType.BOLD, 3, 8], [MarkType.LINK, 6, 11, "https://example.com"]]);
  const { blocks, focus } = splitAt([block], 0, 5);
  assert.equal(focus, 1);
  assert.deepEqual(blocks.map((entry) => entry.text), ["hello", " world"]);
  assert.deepEqual(spans(blocks[0]), [[MarkType.BOLD, 3, 5]]);
  assert.deepEqual(spans(blocks[1]), [[MarkType.BOLD, 0, 3], [MarkType.LINK, 1, 6, "https://example.com"]]);
});

test("joining blocks shifts the second block's marks and merges touching marks", () => {
  const blocks = [rich("ab", [[MarkType.BOLD, 0, 2]]), rich("cd", [[MarkType.BOLD, 0, 1], [MarkType.ITALIC, 1, 2]])];
  const merged = mergeBackwards(blocks, 1);
  assert.equal(merged.blocks.length, 1);
  assert.equal(merged.blocks[0]?.text, "abcd");
  assert.deepEqual(spans(merged.blocks[0]), [[MarkType.BOLD, 0, 3], [MarkType.ITALIC, 3, 4]]);
});

test("split then join gives back the same marks", () => {
  const block = rich("Привіт, світ", [[MarkType.ITALIC, 2, 10], [MarkType.CODE, 8, 12]]);
  const split = splitAt([block], 0, 6);
  const joined = mergeBackwards(split.blocks, 1);
  assert.equal(joined.blocks[0]?.text, "Привіт, світ");
  assert.deepEqual(spans(joined.blocks[0]), spans(block));
});

test("a Markdown prefix removes its characters and shifts the marks left", () => {
  const block = rich("## big title", [[MarkType.BOLD, 3, 6]]);
  const retyped = applyMarkdownPrefix(makeBlock(), richOf(block));
  assert.equal(retyped?.type, BlockType.HEADING);
  assert.equal(retyped?.text, "big title");
  assert.deepEqual(spans(retyped ?? undefined), [[MarkType.BOLD, 0, 3]]);
});

test("code blocks never keep marks", () => {
  const block = rich("x = 1", [[MarkType.BOLD, 0, 1]]);
  const coded = applyMarkdownPrefix(makeBlock(), { text: "```x = 1", marks: [{ type: MarkType.BOLD, start: 3, end: 4, url: "" }] });
  assert.equal(coded?.type, BlockType.CODE);
  assert.deepEqual(spans(coded ?? undefined), []);
  assert.deepEqual(spans(setType([block], 0, BlockType.CODE)[0]), []);
  const joined = mergeBackwards([rich("a", [], BlockType.CODE), rich("b", [[MarkType.BOLD, 0, 1]])], 1);
  assert.deepEqual(spans(joined.blocks[0]), []);
});

test("an unformatted block stays without formatting; clearing marks sends an empty one", () => {
  assert.equal(withRich(makeBlock(), { text: "x", marks: [] }).formatting, undefined);
  const cleared = withRich(rich("x", [[MarkType.BOLD, 0, 1]]), { text: "x", marks: [] });
  assert.notEqual(cleared.formatting, undefined);
  assert.deepEqual(spans(cleared), []);
});

test("a pasted multi-line value becomes several blocks with their own marks and the caret on the last", () => {
  const block = rich("");
  const pasted = {
    text: "one\ntwo\nthree",
    marks: [
      { type: MarkType.BOLD, start: 2, end: 5, url: "" },
      { type: MarkType.ITALIC, start: 8, end: 13, url: "" },
    ],
  };
  const result = splitLines([block], 0, pasted, 13);
  assert.deepEqual(result.blocks.map((entry) => entry.text), ["one", "two", "three"]);
  assert.deepEqual(result.blocks.map(spans), [[[MarkType.BOLD, 2, 3]], [[MarkType.BOLD, 0, 1]], [[MarkType.ITALIC, 0, 5]]]);
  assert.equal(result.focus, 2);
  assert.equal(result.offset, 5);
});

test("Enter in the middle of a line puts the caret at the start of the new block", () => {
  const block = rich("hello world", [[MarkType.BOLD, 0, 11]]);
  const result = splitLines([block], 0, { text: "hello\n world", marks: [{ type: MarkType.BOLD, start: 0, end: 12, url: "" }] }, 6);
  assert.deepEqual(result.blocks.map((entry) => entry.text), ["hello", " world"]);
  assert.deepEqual(result.blocks.map(spans), [[[MarkType.BOLD, 0, 5]], [[MarkType.BOLD, 0, 6]]]);
  assert.equal(result.focus, 1);
  assert.equal(result.offset, 0);
});

test("Backspace does not join two blocks whose marks together exceed the cap", () => {
  const many = (type: number) =>
    rich(
      "ab".repeat(300),
      Array.from({ length: 300 }, (_, index): Span => [type, 2 * index, 2 * index + 1]),
    );
  const blocks = [many(MarkType.BOLD), many(MarkType.ITALIC)];
  const result = mergeBackwards(blocks, 1);
  assert.equal(result.blocks.length, 2);
  assert.equal(result.focus, 1);
  assert.equal(spans(result.blocks[0]).length, 300);
  assert.equal(spans(result.blocks[1]).length, 300);
});
