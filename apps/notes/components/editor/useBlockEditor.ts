import { TITLE_LIMIT } from "@fm/api";
import { BlockType, type Block } from "@fm/sdk/notes/v1/notes_pb";
import type { BlockEditorLabels, BlockEditorProps, BlockFocusRequest, EditorBlock, NoteBlockKind } from "@fm/ui/notes";
import type { RichText, Selection } from "@fm/ui/marks";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useI18n, type Translate } from "../i18n/index.ts";
import {
  applyMarkdownPrefix,
  ensureBlocks,
  insertAfter,
  mergeBackwards,
  moveBlock,
  newBlockId,
  replaceAt,
  richOf,
  splitLines,
  toggleChecked,
  withRich,
} from "./blocks.ts";
import { isConflictCopy, resolveConflict, type ConflictAnswer } from "./conflicts.ts";
import { NATIVE_RICH_TEXT } from "./richText.ts";

export interface ChecklistItem {
  checked: boolean;
  locked?: boolean;
  onToggle?: () => void;
  footer?: ReactNode;
}

export interface BlockEditorInput {
  title: string;
  onChangeTitle: (title: string) => void;
  blocks: Block[];
  onChangeBlocks: (blocks: Block[]) => void;
  editable: boolean;
  focused: number;
  onFocusedChange: (index: number) => void;
  blockKey: (block: Block) => string;
  authorName: (userId: string) => string;
  size?: "compact" | "roomy";
  jump?: { key: string; nonce: number } | null;
  itemOf?: (block: Block, focused: boolean) => ChecklistItem;
  renderImage?: (block: Block) => ReactNode;
}

const KIND: Partial<Record<BlockType, NoteBlockKind>> = {
  [BlockType.PARAGRAPH]: "paragraph",
  [BlockType.HEADING]: "heading",
  [BlockType.TODO]: "todo",
  [BlockType.BULLET]: "bullet",
  [BlockType.NUMBERED]: "numbered",
  [BlockType.QUOTE]: "quote",
  [BlockType.CODE]: "code",
  [BlockType.DIVIDER]: "divider",
  [BlockType.IMAGE]: "image",
};

export function kindOf(type: BlockType): NoteBlockKind {
  return KIND[type] ?? "paragraph";
}

const TYPE_OF: Record<NoteBlockKind, BlockType> = {
  paragraph: BlockType.PARAGRAPH,
  heading: BlockType.HEADING,
  todo: BlockType.TODO,
  bullet: BlockType.BULLET,
  numbered: BlockType.NUMBERED,
  quote: BlockType.QUOTE,
  code: BlockType.CODE,
  divider: BlockType.DIVIDER,
  image: BlockType.IMAGE,
};

export function typeOf(kind: NoteBlockKind): BlockType {
  return TYPE_OF[kind];
}

function plainItem(block: Block): ChecklistItem {
  return { checked: block.checked };
}

export function editorLabels(t: Translate): BlockEditorLabels {
  return {
    bold: t("format.bold"),
    italic: t("format.italic"),
    strike: t("format.strike"),
    code: t("format.code"),
    link: t("format.link"),
    linkAddress: t("format.linkAddress"),
    applyLink: t("format.applyLink"),
    removeLink: t("format.removeLink"),
    undo: t("format.undo"),
    redo: t("format.redo"),
    toolbar: t("format.toolbar"),
    title: t("note.titlePlaceholder"),
    placeholder: t("note.placeholder"),
    image: t("note.imageBlock"),
    todo: t("blockBar.todo"),
    insert: t("gutter.insert"),
    moveUp: t("gutter.moveUp"),
    moveDown: t("gutter.moveDown"),
    keepThis: t("note.keepThis"),
    keepOther: t("note.keepOther"),
    keepBoth: t("note.keepBoth"),
  };
}

export function useBlockEditor({
  title,
  onChangeTitle,
  blocks,
  onChangeBlocks,
  editable,
  focused,
  onFocusedChange,
  blockKey,
  authorName,
  size = "roomy",
  jump = null,
  itemOf = plainItem,
  renderImage,
}: BlockEditorInput): BlockEditorProps {
  const { t } = useI18n();
  const [pending, setPending] = useState<BlockFocusRequest | null>(null);
  const nonce = useRef(0);
  const rows = useMemo(() => ensureBlocks(blocks), [blocks]);
  const labels = useMemo(() => editorLabels(t), [t]);
  const richCache = useRef(new WeakMap<Block, RichText>());

  const request = (next: readonly Block[], index: number, offset: number) => {
    const target = next[index];
    if (target) {
      nonce.current += 1;
      setPending({ key: blockKey(target), offset, nonce: nonce.current });
    }
    onFocusedChange(index);
  };

  const jumped = useRef(jump?.nonce ?? 0);
  useEffect(() => {
    if (!jump || jump.nonce === jumped.current) return;
    jumped.current = jump.nonce;
    const target = blocks.find((block) => blockKey(block) === jump.key);
    if (!target) return;
    nonce.current += 1;
    setPending({ key: jump.key, offset: target.text.length, nonce: nonce.current });
  }, [jump, blocks, blockKey]);

  const variantMessage = (block: Block): string => {
    const who = authorName(block.conflictAuthorUserId);
    if (block.conflictOfTitle) return who ? t("note.titleVariantBy", { who }) : t("note.titleVariant");
    return who ? t("note.variantBy", { who }) : t("note.variant");
  };

  const richOfCached = (block: Block): RichText => {
    const cached = richCache.current.get(block);
    if (cached) return cached;
    const rich = richOf(block);
    richCache.current.set(block, rich);
    return rich;
  };

  const items = rows.map((block, index) => (block.type === BlockType.TODO ? itemOf(block, focused === index) : plainItem(block)));

  const editorBlocks: EditorBlock[] = rows.map((block, index) => {
    const item = items[index] ?? plainItem(block);
    return {
      key: blockKey(block),
      kind: kindOf(block.type),
      value: richOfCached(block),
      level: block.level,
      checked: item.checked,
      locked: item.locked ?? false,
      conflict: isConflictCopy(block) ? variantMessage(block) : undefined,
      footer: item.footer,
      image: block.type === BlockType.IMAGE ? renderImage?.(block) : undefined,
    };
  });

  return {
    title,
    onChangeTitle,
    titleLimit: TITLE_LIMIT,
    blocks: editorBlocks,
    editable,
    size,
    rich: NATIVE_RICH_TEXT,
    labels,
    focusRequest: pending,
    onPlaced: () => setPending(null),
    onFocus: (index) => onFocusedChange(index),
    onChangeText: (index: number, next: RichText, selection: Selection) => {
      const block = blocks[index];
      if (!block) return;

      if (next.text.includes("\n")) {
        const split = splitLines(blocks, index, next, selection.start);
        onChangeBlocks(split.blocks);
        request(split.blocks, split.focus, split.offset);
        return;
      }

      const retyped = applyMarkdownPrefix(block, next);
      if (retyped) {
        const replaced = replaceAt(blocks, index, retyped);
        onChangeBlocks(replaced);
        request(replaced, index, retyped.text.length);
        return;
      }

      onChangeBlocks(replaceAt(blocks, index, withRich(block, next)));
    },
    onBackspaceAtStart: (index) => {
      const merged = mergeBackwards(blocks, index);
      onChangeBlocks(merged.blocks);
      request(merged.blocks, merged.focus, merged.offset);
    },
    onToggle: (index) => {
      const toggle = items[index]?.onToggle;
      if (toggle) toggle();
      else onChangeBlocks(toggleChecked(blocks, index));
    },
    onInsert: (index) => {
      const next = insertAfter(blocks, index);
      onChangeBlocks(next.blocks);
      request(next.blocks, next.focus, 0);
    },
    onMove: (index, delta) => {
      const next = moveBlock(blocks, index, delta);
      if (next.focus === index) return;
      onChangeBlocks(next.blocks);
      onFocusedChange(next.focus);
    },
    onResolve: (index, answer: ConflictAnswer) => {
      const resolved = resolveConflict(blocks, index, answer, newBlockId);
      if (resolved.title !== undefined) onChangeTitle(resolved.title);
      onChangeBlocks(resolved.blocks);
    },
  };
}
