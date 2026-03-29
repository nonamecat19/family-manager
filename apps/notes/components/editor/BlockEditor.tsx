import { TITLE_LIMIT } from "@fm/api";
import { BlockType, type Block } from "@fm/sdk/notes/v1/notes_pb";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { Divider, Icon, organic, type IconName } from "@fm/ui/notes-app";
import { ConflictChoice, RichBlockInput, type RichBlockLabels } from "@fm/ui/notes";
import type { RichText, Selection } from "@fm/ui/marks";
import { useI18n } from "../i18n/index.ts";
import {
  NO_BLOCK,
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


export const BLOCK_COLUMN_WIDTH = 560;
export const GUTTER_LANE = 52;

export interface BlockEditorProps {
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

export interface ChecklistItem {
  checked: boolean;
  locked?: boolean;
  onToggle?: () => void;
  footer?: ReactNode;
}

interface PendingFocus {
  key: string;
  offset: number;
  nonce: number;
}

export function BlockEditor({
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
}: BlockEditorProps) {
  const { t } = useI18n();
  const [pending, setPending] = useState<PendingFocus | null>(null);
  const nonce = useRef(0);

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

  const handleText = (index: number, next: RichText, selection: Selection) => {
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
  };

  const handleBackspaceAtStart = (index: number) => {
    const merged = mergeBackwards(blocks, index);
    onChangeBlocks(merged.blocks);
    request(merged.blocks, merged.focus, merged.offset);
  };

  const handleInsert = (index: number) => {
    const next = insertAfter(blocks, index);
    onChangeBlocks(next.blocks);
    request(next.blocks, next.focus, 0);
  };

  const handleMove = (index: number, delta: number) => {
    const next = moveBlock(blocks, index, delta);
    if (next.focus === index) return;
    onChangeBlocks(next.blocks);
    onFocusedChange(next.focus);
  };

  const handleResolve = (index: number, answer: ConflictAnswer) => {
    const resolved = resolveConflict(blocks, index, answer, newBlockId);
    if (resolved.title !== undefined) onChangeTitle(resolved.title);
    onChangeBlocks(resolved.blocks);
  };

  const variantMessage = (block: Block): string => {
    const who = authorName(block.conflictAuthorUserId);
    if (block.conflictOfTitle) return who ? t("note.titleVariantBy", { who }) : t("note.titleVariant");
    return who ? t("note.variantBy", { who }) : t("note.variant");
  };

  const lane = editable && size === "roomy";

  return (
    <View className={`gap-0.5 ${lane ? "pl-13" : ""}`}>
      <TextInput
        value={title}
        onChangeText={onChangeTitle}
        editable={editable}
        placeholder={t("note.titlePlaceholder")}
        placeholderTextColor={organic.neutral[600]}
        multiline
        accessibilityLabel={t("note.titlePlaceholder")}
        className={`font-cap text-fg ${size === "roomy" ? "text-33 leading-[40px]" : "text-26 leading-[32px]"}`}
        style={{ letterSpacing: -0.6 }}
        onFocus={() => onFocusedChange(NO_BLOCK)}
        maxLength={TITLE_LIMIT}
      />

      <View className="h-[10px]" />

      {ensureBlocks(blocks).map((block, index, rows) => {
        const item = block.type === BlockType.TODO ? itemOf(block, focused === index) : plainItem(block);
        return (
          <BlockRow
            key={blockKey(block)}
            footer={item.footer}
            image={block.type === BlockType.IMAGE ? renderImage?.(block) : null}
            locked={item.locked ?? false}
            conflict={
              editable && isConflictCopy(block) ? (
                <ConflictChoice
                  message={variantMessage(block)}
                  keepLabel={t("note.keepThis")}
                  discardLabel={t("note.keepOther")}
                  bothLabel={t("note.keepBoth")}
                  onKeep={() => handleResolve(index, "this")}
                  onDiscard={() => handleResolve(index, "other")}
                  onKeepBoth={() => handleResolve(index, "both")}
                />
              ) : null
            }
            block={item.checked === block.checked ? block : { ...block, checked: item.checked }}
            index={index}
            editable={editable}
            isFocused={focused === index}
            pending={pending && pending.key === blockKey(block) ? pending : null}
            onPlaced={() => setPending(null)}
            onFocus={() => onFocusedChange(index)}
            onChangeText={(next, selection) => handleText(index, next, selection)}
            onBackspaceAtStart={() => handleBackspaceAtStart(index)}
            onToggle={item.onToggle ?? (() => onChangeBlocks(toggleChecked(blocks, index)))}
            ordinal={ordinalOf(blocks, index)}
            gutter={lane}
            onInsert={() => handleInsert(index)}
            onMoveUp={index > 0 ? () => handleMove(index, -1) : undefined}
            onMoveDown={index < rows.length - 1 ? () => handleMove(index, 1) : undefined}
          />
        );
      })}
    </View>
  );
}

function plainItem(block: Block): ChecklistItem {
  return { checked: block.checked };
}

function ordinalOf(blocks: readonly Block[], index: number): number {
  let n = 1;
  for (let i = index - 1; i >= 0; i--) {
    if (blocks[i]?.type !== BlockType.NUMBERED) break;
    n += 1;
  }
  return n;
}

interface BlockRowProps {
  block: Block;
  index: number;
  editable: boolean;
  isFocused: boolean;
  pending: PendingFocus | null;
  onPlaced: () => void;
  ordinal: number;
  gutter: boolean;
  conflict: ReactNode;
  footer: ReactNode;
  image: ReactNode;
  locked: boolean;
  onFocus: () => void;
  onChangeText: (next: RichText, selection: Selection) => void;
  onBackspaceAtStart: () => void;
  onToggle: () => void;
  onInsert: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

function BlockRow({
  block,
  editable,
  pending,
  onPlaced,
  ordinal,
  gutter,
  conflict,
  footer,
  image,
  locked,
  onFocus,
  onChangeText,
  onBackspaceAtStart,
  onToggle,
  onInsert,
  onMoveUp,
  onMoveDown,
}: BlockRowProps) {
  const { t } = useI18n();
  const rich = useMemo(() => richOf(block), [block]);
  const labels = useMemo<RichBlockLabels>(
    () => ({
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
    }),
    [t],
  );

  const wrap = (body: ReactNode) => (
    <View>
      {gutter ? (
        <BlockGutter onInsert={onInsert} onMoveUp={onMoveUp} onMoveDown={onMoveDown} />
      ) : null}
      {body}
      {footer}
      {conflict}
    </View>
  );

  if (block.type === BlockType.DIVIDER) {
    return wrap(
      <View className="py-3.5">
        <Divider />
      </View>,
    );
  }

  if (block.type === BlockType.IMAGE && image) return wrap(image);

  if (block.type === BlockType.IMAGE) {
    return wrap(
      <View className="py-1.5">
        <View
          accessible
          accessibilityLabel={t("note.imageBlock")}
          className="h-[92px] flex-row items-center justify-center gap-sm rounded-xl border border-dashed border-neutral-300"
        >
          <Icon name="image" size={16} color={organic.neutral[600]} />
          <Text className="font-fig text-12 text-neutral-700">{t("note.imageBlock")}</Text>
        </View>
      </View>,
    );
  }

  const text = (
    <RichBlockInput
      value={rich}
      onChange={onChangeText}
      editable={editable}
      rich={NATIVE_RICH_TEXT}
      formatting={block.type !== BlockType.CODE}
      focusRequest={pending}
      onPlaced={onPlaced}
      onFocus={onFocus}
      onBackspaceAtStart={onBackspaceAtStart}
      placeholder={block.text === "" ? t("note.placeholder") : undefined}
      accessibilityLabel={t("note.placeholder")}
      labels={labels}
      className={`${textClassFor(block.type)} ${
        block.type === BlockType.TODO && block.checked ? "line-through opacity-50" : ""
      }`}
      textStyle={headingStyle(block)}
    />
  );

  if (block.type === BlockType.TODO) {
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.75">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: block.checked, disabled: !editable || locked }}
          aria-checked={block.checked}
          accessibilityLabel={block.text || t("blockBar.todo")}
          disabled={!editable || locked}
          onPress={onToggle}
          hitSlop={8}
          className="mt-1.5 h-[17px] w-[17px] flex-none items-center justify-center rounded-md border"
          style={{
            borderColor: block.checked ? organic.accent.DEFAULT : organic.neutral[600],
            backgroundColor: block.checked ? organic.accent.DEFAULT : "transparent",
            borderWidth: 1.5,
          }}
        >
          {block.checked ? <Icon name="check" size={11} color={organic.bg} /> : null}
        </Pressable>
        {text}
      </View>,
    );
  }

  if (block.type === BlockType.BULLET) {
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.5">
        <View className="mt-2.75 h-1.25 w-1.25 flex-none rounded-full bg-neutral-600" />
        {text}
      </View>,
    );
  }

  if (block.type === BlockType.NUMBERED) {
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.5">
        <Text className="mt-xs w-[16px] flex-none text-right font-fig-med text-14 text-neutral-700">
          {ordinal}.
        </Text>
        {text}
      </View>,
    );
  }

  if (block.type === BlockType.QUOTE) {
    return wrap(
      <View
        className="my-1.5 flex-row pl-3.5"
        style={{ borderLeftWidth: 2, borderLeftColor: organic.accent.DEFAULT }}
      >
        {text}
      </View>,
    );
  }

  if (block.type === BlockType.CODE) {
    return wrap(<View className="my-1.5 rounded-xl bg-surface px-3 py-2.25">{text}</View>);
  }

  return wrap(<View className="flex-row py-0.5">{text}</View>);
}

function BlockGutter({
  onInsert,
  onMoveUp,
  onMoveDown,
}: {
  onInsert: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { t } = useI18n();
  return (
    <View className="absolute left-[-52px] top-[4px] flex-row items-center gap-0.25">
      <GutterButton icon="plus" label={t("gutter.insert")} onPress={onInsert} />
      <GutterButton icon="caret-up" label={t("gutter.moveUp")} onPress={onMoveUp} />
      <GutterButton icon="caret-down" label={t("gutter.moveDown")} onPress={onMoveDown} />
    </View>
  );
}

function GutterButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={6}
      className={`p-0.25 ${onPress ? "" : "opacity-30"}`}
    >
      <Icon name={icon} size={13} color={organic.neutral[600]} />
    </Pressable>
  );
}

const PARAGRAPH_CLASS = "font-fig text-15.5 leading-[27px] text-fg";

const TEXT_CLASS: Partial<Record<BlockType, string>> = {
  [BlockType.PARAGRAPH]: PARAGRAPH_CLASS,
  [BlockType.HEADING]: "font-fig-semi text-fg",
  [BlockType.TODO]: "font-fig text-15.5 leading-[24px] text-fg",
  [BlockType.BULLET]: "font-fig text-15.5 leading-[26px] text-fg",
  [BlockType.NUMBERED]: "font-fig text-15.5 leading-[26px] text-fg",
  [BlockType.QUOTE]: "font-fig text-15 leading-[25px] text-neutral-900",
  [BlockType.CODE]: "font-fig text-13.5 leading-[21px] text-accent-800",
};

function textClassFor(type: BlockType): string {
  return TEXT_CLASS[type] ?? PARAGRAPH_CLASS;
}

const HEADING_SIZES: Record<number, { fontSize: number; lineHeight: number }> = {
  1: { fontSize: 24, lineHeight: 32 },
  2: { fontSize: 20, lineHeight: 28 },
  3: { fontSize: 17, lineHeight: 25 },
};

const HEADING_DEFAULT = { fontSize: 20, lineHeight: 28 };

function headingStyle(block: Block) {
  if (block.type !== BlockType.HEADING) return undefined;
  const size = HEADING_SIZES[block.level] ?? HEADING_DEFAULT;
  return { fontSize: size.fontSize, lineHeight: size.lineHeight, letterSpacing: -0.3 };
}
