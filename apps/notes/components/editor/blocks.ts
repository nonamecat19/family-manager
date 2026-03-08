import { create } from "@bufbuild/protobuf";
import { BlockSchema, BlockType, FormattingSchema, MarkSchema, type Block } from "@fm/sdk/notes/v1/notes_pb";
import { fitsMarks, joinRich, normalizeMarks, replaceRange, splitRich, type RichText } from "@fm/ui/marks";


export const NO_BLOCK = -1;

export function canRetype(blocks: readonly Block[], index: number): boolean {
  const block = blocks[index];
  return block !== undefined && !HOLDS_NO_TEXT.has(block.type);
}

let counter = 0;

export function newBlockId(): string {
  counter += 1;
  return `b${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function makeBlock(partial: Partial<Omit<Block, "$typeName">> = {}): Block {
  return create(BlockSchema, {
    id: partial.id ?? newBlockId(),
    type: partial.type ?? BlockType.PARAGRAPH,
    text: partial.text ?? "",
    checked: partial.checked ?? false,
    level: partial.level ?? 0,
    imageUrl: partial.imageUrl ?? "",
    language: partial.language ?? "",
  });
}

export function richOf(block: Block): RichText {
  return {
    text: block.text,
    marks: (block.formatting?.marks ?? []).map((mark) => ({ type: mark.type, start: mark.start, end: mark.end, url: mark.url })),
  };
}

export function withRich(block: Block, rich: RichText): Block {
  const marks = normalizeMarks(rich.text, rich.marks);
  const formatting =
    marks.length === 0 && block.formatting === undefined
      ? undefined
      : create(FormattingSchema, { marks: marks.map((mark) => create(MarkSchema, mark)) });
  return { ...block, text: rich.text, formatting };
}

export function ensureBlocks(blocks: readonly Block[]): Block[] {
  return blocks.length > 0 ? [...blocks] : [makeBlock()];
}

export function replaceAt(blocks: readonly Block[], index: number, next: Block): Block[] {
  const out = [...blocks];
  out[index] = next;
  return out;
}

export function splitAt(blocks: readonly Block[], index: number, offset: number): {
  blocks: Block[];
  focus: number;
} {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks], focus: index };
  const [head, tail] = splitRich(richOf(block), offset);
  const carried = CARRIES_TO_NEXT_LINE.has(block.type) ? block.type : BlockType.PARAGRAPH;
  const next = withRich(
    makeBlock({
      type: carried,
      level: carried === block.type ? block.level : 0,
    }),
    carried === BlockType.CODE ? { text: tail.text, marks: [] } : tail,
  );
  const out = [...blocks];
  out[index] = withRich(block, head);
  out.splice(index + 1, 0, next);
  return { blocks: out, focus: index + 1 };
}

export function mergeBackwards(blocks: readonly Block[], index: number): {
  blocks: Block[];
  focus: number;
  offset: number;
} {
  const block = blocks[index];
  if (!block) return { blocks: [...blocks], focus: index, offset: 0 };

  if (block.type !== BlockType.PARAGRAPH) {
    return {
      blocks: replaceAt(blocks, index, { ...block, type: BlockType.PARAGRAPH, level: 0, checked: false }),
      focus: index,
      offset: 0,
    };
  }
  if (index === 0) return { blocks: [...blocks], focus: 0, offset: 0 };

  const previous = blocks[index - 1];
  if (!previous) return { blocks: [...blocks], focus: index, offset: 0 };
  if (HOLDS_NO_TEXT.has(previous.type)) return { blocks: [...blocks], focus: index, offset: 0 };
  const offset = previous.text.length;
  const joined = previous.type === BlockType.CODE ? { text: previous.text + block.text, marks: [] } : joinRich(richOf(previous), richOf(block));
  if (!fitsMarks(joined)) return { blocks: [...blocks], focus: index, offset: 0 };
  const out = [...blocks];
  out[index - 1] = withRich(previous, joined);
  out.splice(index, 1);
  return { blocks: out, focus: index - 1, offset };
}

export function insertAfter(blocks: readonly Block[], index: number): { blocks: Block[]; focus: number } {
  const out = [...blocks];
  const at = Math.min(Math.max(index + 1, 0), out.length);
  out.splice(at, 0, makeBlock());
  return { blocks: out, focus: at };
}

export function moveBlock(blocks: readonly Block[], index: number, delta: number): { blocks: Block[]; focus: number } {
  const to = index + delta;
  if (index < 0 || index >= blocks.length || to < 0 || to >= blocks.length) {
    return { blocks: [...blocks], focus: index };
  }
  const out = [...blocks];
  const [moved] = out.splice(index, 1);
  if (!moved) return { blocks: [...blocks], focus: index };
  out.splice(to, 0, moved);
  return { blocks: out, focus: to };
}

export function insertDivider(blocks: readonly Block[], index: number): { blocks: Block[]; focus: number } {
  const source = blocks[index];
  const out = [...blocks];
  const rule = makeBlock({ type: BlockType.DIVIDER });

  if (source && source.type === BlockType.PARAGRAPH && source.text === "") {
    out[index] = { ...rule, id: source.id };
    out.splice(index + 1, 0, makeBlock());
    return { blocks: out, focus: index + 1 };
  }

  const at = Math.min(Math.max(index + 1, 0), out.length);
  out.splice(at, 0, rule, makeBlock());
  return { blocks: out, focus: at + 1 };
}

export function setType(blocks: readonly Block[], index: number, type: BlockType): Block[] {
  const block = blocks[index];
  if (!block) return [...blocks];
  if (HOLDS_NO_TEXT.has(block.type) || HOLDS_NO_TEXT.has(type)) return [...blocks];
  const level = type === BlockType.HEADING ? Math.max(1, block.level || 2) : 0;
  const retyped = { ...block, type, level, checked: type === BlockType.TODO ? block.checked : false };
  return replaceAt(blocks, index, type === BlockType.CODE ? withRich(retyped, { text: block.text, marks: [] }) : retyped);
}

export function toggleChecked(blocks: readonly Block[], index: number): Block[] {
  const block = blocks[index];
  if (!block || block.type !== BlockType.TODO) return [...blocks];
  return replaceAt(blocks, index, { ...block, checked: !block.checked });
}

export function applyMarkdownPrefix(block: Block, rich: RichText): Block | null {
  if (block.type !== BlockType.PARAGRAPH) return null;
  for (const rule of PREFIXES) {
    const match = rule.pattern.exec(rich.text);
    if (!match) continue;
    const rest = replaceRange(rich, 0, match[0].length, "");
    return withRich(
      {
        ...block,
        type: rule.type,
        level: rule.level ?? 0,
        language: rule.type === BlockType.CODE ? block.language : "",
      },
      rule.type === BlockType.CODE ? { text: rest.text, marks: [] } : rest,
    );
  }
  return null;
}

export function splitLines(
  blocks: readonly Block[],
  index: number,
  rich: RichText,
  caret: number,
): { blocks: Block[]; focus: number; offset: number } {
  let current: Block[] = [...blocks];
  let at = index;
  let rest = rich;
  let cut = rest.text.indexOf("\n");
  while (cut >= 0) {
    const block = current[at];
    if (!block) break;
    current = replaceAt(current, at, withRich(block, replaceRange(rest, cut, cut + 1, "")));
    const split = splitAt(current, at, cut);
    current = split.blocks;
    at = split.focus;
    const next = current[at];
    if (!next) break;
    rest = richOf(next);
    cut = rest.text.indexOf("\n");
  }
  const lastBreak = rich.text.lastIndexOf("\n", Math.max(caret - 1, 0));
  const offset = Math.min(Math.max(caret - lastBreak - 1, 0), rest.text.length);
  return { blocks: current, focus: at, offset };
}

interface PrefixRule {
  pattern: RegExp;
  type: BlockType;
  level?: number;
}

const PREFIXES: readonly PrefixRule[] = [
  { pattern: /^### /, type: BlockType.HEADING, level: 3 },
  { pattern: /^## /, type: BlockType.HEADING, level: 2 },
  { pattern: /^# /, type: BlockType.HEADING, level: 1 },
  { pattern: /^\[[ xX]?\] /, type: BlockType.TODO },
  { pattern: /^[-*] /, type: BlockType.BULLET },
  { pattern: /^\d+\. /, type: BlockType.NUMBERED },
  { pattern: /^> /, type: BlockType.QUOTE },
  { pattern: /^```/, type: BlockType.CODE },
];

const HOLDS_NO_TEXT: ReadonlySet<BlockType> = new Set([BlockType.DIVIDER, BlockType.IMAGE]);

const CARRIES_TO_NEXT_LINE: ReadonlySet<BlockType> = new Set([
  BlockType.TODO,
  BlockType.BULLET,
  BlockType.NUMBERED,
  BlockType.QUOTE,
  BlockType.CODE,
]);

export function outline(blocks: readonly Block[]): { id: string; text: string; level: number }[] {
  return blocks
    .filter((b) => b.type === BlockType.HEADING && b.text.trim() !== "")
    .map((b) => ({ id: b.id, text: b.text.trim(), level: b.level || 1 }));
}

export function isEmptyDocument(title: string, blocks: readonly Block[]): boolean {
  if (title.trim() !== "") return false;
  return blocks.every((b) => b.text.trim() === "" && b.imageUrl === "");
}
