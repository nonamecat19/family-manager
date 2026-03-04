import type { Block } from "@fm/sdk/notes/v1/notes_pb";
import type { RichText, Selection } from "@fm/ui/marks";

import { applyMarkdownPrefix, insertAfter, mergeBackwards, replaceAt, splitLines, withRich } from "./blocks.ts";

export interface EditResult {
  blocks: Block[];
  focus?: { index: number; offset: number };
}

export function textEdit(blocks: readonly Block[], index: number, next: RichText, selection: Selection): EditResult | null {
  const block = blocks[index];
  if (!block) return null;

  if (next.text.includes("\n")) {
    const split = splitLines(blocks, index, next, selection.start);
    return { blocks: split.blocks, focus: { index: split.focus, offset: split.offset } };
  }

  const retyped = applyMarkdownPrefix(block, next);
  if (retyped) {
    const replaced = replaceAt(blocks, index, retyped);
    return { blocks: replaced, focus: { index, offset: retyped.text.length } };
  }

  return { blocks: replaceAt(blocks, index, withRich(block, next)) };
}

export function backspaceEdit(blocks: readonly Block[], index: number): EditResult {
  const merged = mergeBackwards(blocks, index);
  return { blocks: merged.blocks, focus: { index: merged.focus, offset: merged.offset } };
}

export function insertEdit(blocks: readonly Block[], index: number): EditResult {
  const next = insertAfter(blocks, index);
  return { blocks: next.blocks, focus: { index: next.focus, offset: 0 } };
}
