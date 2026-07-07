import { memo, useEffect, useMemo, useRef, type ComponentRef, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { Icon, type IconName } from "../icons.tsx";
import { Divider } from "../layout/Divider.tsx";
import { useTheme } from "../theme.tsx";
import { ConflictChoice } from "./ConflictChoice.tsx";
import type { RichText, Selection } from "./marks.ts";
import { RichBlockInput } from "./RichBlockInput";
import type { RichBlockLabels } from "./richTypes.ts";

export const BLOCK_COLUMN_WIDTH = 560;
export const GUTTER_LANE = 52;
export const TITLE_BLOCK = -1;

export type NoteBlockKind = "paragraph" | "heading" | "todo" | "bullet" | "numbered" | "quote" | "code" | "divider" | "image";

export type ConflictAnswer = "this" | "other" | "both";

export interface EditorBlock {
  key: string;
  kind: NoteBlockKind;
  value: RichText;
  level?: number;
  checked?: boolean;
  locked?: boolean;
  conflict?: string;
  footer?: ReactNode;
  image?: ReactNode;
}

export interface BlockEditorLabels extends RichBlockLabels {
  title: string;
  placeholder: string;
  image: string;
  todo: string;
  insert: string;
  moveUp: string;
  moveDown: string;
  keepThis: string;
  keepOther: string;
  keepBoth: string;
}

export interface BlockFocusRequest {
  key: string;
  offset: number;
  nonce: number;
}

export interface BlockEditorProps {
  title: string;
  onChangeTitle: (title: string) => void;
  blocks: readonly EditorBlock[];
  editable: boolean;
  labels: BlockEditorLabels;
  onFocus: (index: number) => void;
  onChangeText: (index: number, next: RichText, selection: Selection) => void;
  onBackspaceAtStart: (index: number) => void;
  onToggle: (index: number) => void;
  onInsert: (index: number) => void;
  onMove: (index: number, delta: number) => void;
  onResolve: (index: number, answer: ConflictAnswer) => void;
  focusRequest?: BlockFocusRequest | null;
  onPlaced?: () => void;
  titleLimit?: number;
  size?: "compact" | "roomy";
  rich?: boolean;
  titleFocus?: boolean;
  onTitleFocused?: () => void;
}

type TitleInput = ComponentRef<typeof TextInput> & { select?: () => void };

function focusTitle(input: TitleInput, length: number) {
  input.focus();
  if (typeof input.select === "function") input.select();
  else input.setSelection(0, length);
}

export function BlockEditor({
  title,
  onChangeTitle,
  blocks,
  editable,
  labels,
  onFocus,
  onChangeText,
  onBackspaceAtStart,
  onToggle,
  onInsert,
  onMove,
  onResolve,
  focusRequest = null,
  onPlaced,
  titleLimit,
  size = "roomy",
  rich = false,
  titleFocus = false,
  onTitleFocused,
}: BlockEditorProps) {
  const t = useTheme();
  const lane = editable && size === "roomy";
  const titleRef = useRef<TitleInput>(null);
  const titleNow = useRef({ length: title.length, onTitleFocused });
  titleNow.current = { length: title.length, onTitleFocused };

  useEffect(() => {
    const input = titleRef.current;
    if (!titleFocus || !editable || !input) return;
    focusTitle(input, titleNow.current.length);
    titleNow.current.onTitleFocused?.();
  }, [titleFocus, editable]);

  return (
    <View className={`gap-0.5 ${lane ? "pl-13" : ""}`}>
      <TextInput
        ref={titleRef}
        value={title}
        onChangeText={onChangeTitle}
        editable={editable}
        placeholder={labels.title}
        placeholderTextColor={t.neutral[600]}
        multiline
        accessibilityLabel={labels.title}
        className={`font-cap ${size === "roomy" ? "text-33 leading-[40px]" : "text-26 leading-[32px]"}`}
        style={{ letterSpacing: -0.6, color: t.text }}
        onFocus={() => onFocus(TITLE_BLOCK)}
        maxLength={titleLimit}
      />

      <View className="h-[10px]" />

      {blocks.map((block, index) => (
        <BlockRow
          key={block.key}
          block={block}
          index={index}
          ordinal={ordinalOf(blocks, index)}
          editable={editable}
          rich={rich}
          gutter={lane}
          last={index === blocks.length - 1}
          labels={labels}
          pending={focusRequest && focusRequest.key === block.key ? focusRequest : null}
          onPlaced={onPlaced}
          onFocus={onFocus}
          onChangeText={onChangeText}
          onBackspaceAtStart={onBackspaceAtStart}
          onToggle={onToggle}
          onInsert={onInsert}
          onMove={onMove}
          onResolve={onResolve}
        />
      ))}
    </View>
  );
}

function ordinalOf(blocks: readonly EditorBlock[], index: number): number {
  let n = 1;
  for (let i = index - 1; i >= 0; i--) {
    if (blocks[i]?.kind !== "numbered") break;
    n += 1;
  }
  return n;
}

interface BlockRowProps {
  block: EditorBlock;
  index: number;
  ordinal: number;
  editable: boolean;
  rich: boolean;
  gutter: boolean;
  last: boolean;
  labels: BlockEditorLabels;
  pending: BlockFocusRequest | null;
  onPlaced?: () => void;
  onFocus: (index: number) => void;
  onChangeText: (index: number, next: RichText, selection: Selection) => void;
  onBackspaceAtStart: (index: number) => void;
  onToggle: (index: number) => void;
  onInsert: (index: number) => void;
  onMove: (index: number, delta: number) => void;
  onResolve: (index: number, answer: ConflictAnswer) => void;
}

const BlockRow = memo(function BlockRow({
  block,
  index,
  ordinal,
  editable,
  rich,
  gutter,
  last,
  labels,
  pending,
  onPlaced,
  onFocus,
  onChangeText,
  onBackspaceAtStart,
  onToggle,
  onInsert,
  onMove,
  onResolve,
}: BlockRowProps) {
  const t = useTheme();
  const textLabels = useMemo<RichBlockLabels>(
    () => ({
      bold: labels.bold,
      italic: labels.italic,
      strike: labels.strike,
      code: labels.code,
      link: labels.link,
      linkAddress: labels.linkAddress,
      applyLink: labels.applyLink,
      removeLink: labels.removeLink,
      undo: labels.undo,
      redo: labels.redo,
      toolbar: labels.toolbar,
    }),
    [labels],
  );
  const checked = block.checked ?? false;
  const locked = block.locked ?? false;

  const wrap = (body: ReactNode) => (
    <View>
      {gutter ? (
        <BlockGutter
          labels={labels}
          onInsert={() => onInsert(index)}
          onMoveUp={index > 0 ? () => onMove(index, -1) : undefined}
          onMoveDown={last ? undefined : () => onMove(index, 1)}
        />
      ) : null}
      {body}
      {block.footer}
      {editable && block.conflict ? (
        <ConflictChoice
          message={block.conflict}
          keepLabel={labels.keepThis}
          discardLabel={labels.keepOther}
          bothLabel={labels.keepBoth}
          onKeep={() => onResolve(index, "this")}
          onDiscard={() => onResolve(index, "other")}
          onKeepBoth={() => onResolve(index, "both")}
        />
      ) : null}
    </View>
  );

  if (block.kind === "divider") {
    return wrap(
      <View className="py-3.5">
        <Divider />
      </View>,
    );
  }

  if (block.kind === "image" && block.image) return wrap(block.image);

  if (block.kind === "image") {
    return wrap(
      <View className="py-1.5">
        <View
          accessible
          accessibilityLabel={labels.image}
          className="h-[92px] flex-row items-center justify-center gap-sm rounded-xl border border-dashed"
          style={{ borderColor: t.neutral[300] }}
        >
          <Icon name="image" size={16} color={t.neutral[600]} />
          <Text className="font-fig text-12" style={{ color: t.neutral[700] }}>
            {labels.image}
          </Text>
        </View>
      </View>,
    );
  }

  const text = (
    <RichBlockInput
      value={block.value}
      onChange={(next, selection) => onChangeText(index, next, selection)}
      editable={editable}
      rich={rich}
      formatting={block.kind !== "code"}
      focusRequest={pending}
      onPlaced={onPlaced}
      onFocus={() => onFocus(index)}
      onBackspaceAtStart={() => onBackspaceAtStart(index)}
      placeholder={block.value.text === "" ? labels.placeholder : undefined}
      accessibilityLabel={labels.placeholder}
      labels={textLabels}
      className={`${TEXT_CLASS[block.kind] ?? PARAGRAPH_CLASS} ${block.kind === "todo" && checked ? "line-through" : ""}`}
      textStyle={textStyleOf(block, block.kind === "todo" && checked ? t.muted : t.text, t.neutral[900], t.accent[800])}
    />
  );

  if (block.kind === "todo") {
    const toggle = () => onToggle(index);
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.75">
        <Pressable
          {...pressA11y("checkbox", { checked, disabled: !editable || locked }, toggle)}
          accessibilityLabel={block.value.text.trim() || labels.todo}
          disabled={!editable || locked}
          onPress={toggle}
          hitSlop={8}
          className="mt-1.5 h-[17px] w-[17px] flex-none items-center justify-center rounded-md border"
          style={{
            borderColor: checked ? t.accent.DEFAULT : t.neutral[600],
            backgroundColor: checked ? t.accent.DEFAULT : "transparent",
            borderWidth: 1.5,
          }}
        >
          {checked ? <Icon name="check" size={11} color={t.accentFg} /> : null}
        </Pressable>
        {text}
      </View>,
    );
  }

  if (block.kind === "bullet") {
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.5">
        <View className="mt-2.75 h-1.25 w-1.25 flex-none rounded-full" style={{ backgroundColor: t.neutral[600] }} />
        {text}
      </View>,
    );
  }

  if (block.kind === "numbered") {
    return wrap(
      <View className="flex-row items-start gap-2.5 py-0.5">
        <Text className="mt-xs w-[16px] flex-none text-right font-fig-med text-14" style={{ color: t.neutral[700] }}>
          {ordinal}.
        </Text>
        {text}
      </View>,
    );
  }

  if (block.kind === "quote") {
    return wrap(
      <View className="my-1.5 flex-row pl-3.5" style={{ borderLeftWidth: 2, borderLeftColor: t.accent.DEFAULT }}>
        {text}
      </View>,
    );
  }

  if (block.kind === "code") {
    return wrap(
      <View className="my-1.5 rounded-xl px-3 py-2.25" style={{ backgroundColor: t.surface }}>
        {text}
      </View>,
    );
  }

  return wrap(<View className="flex-row py-0.5">{text}</View>);
});

function BlockGutter({
  labels,
  onInsert,
  onMoveUp,
  onMoveDown,
}: {
  labels: BlockEditorLabels;
  onInsert: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  return (
    <View className="absolute left-[-52px] top-[4px] flex-row items-center gap-0.25">
      <GutterButton icon="plus" label={labels.insert} onPress={onInsert} />
      <GutterButton icon="caret-up" label={labels.moveUp} onPress={onMoveUp} />
      <GutterButton icon="caret-down" label={labels.moveDown} onPress={onMoveDown} />
    </View>
  );
}

function GutterButton({ icon, label, onPress }: { icon: IconName; label: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      {...pressA11y("button", { disabled: !onPress })}
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={6}
      className={`p-0.25 ${onPress ? "" : "opacity-30"}`}
    >
      <Icon name={icon} size={13} color={t.neutral[600]} />
    </Pressable>
  );
}

const PARAGRAPH_CLASS = "font-fig text-15.5 leading-[27px]";

const TEXT_CLASS: Partial<Record<NoteBlockKind, string>> = {
  paragraph: PARAGRAPH_CLASS,
  heading: "font-fig-semi",
  todo: "font-fig text-15.5 leading-[24px]",
  bullet: "font-fig text-15.5 leading-[26px]",
  numbered: "font-fig text-15.5 leading-[26px]",
  quote: "font-fig text-15 leading-[25px]",
  code: "font-fig text-13.5 leading-[21px]",
};

const HEADING_SIZES: Record<number, { fontSize: number; lineHeight: number }> = {
  1: { fontSize: 24, lineHeight: 32 },
  2: { fontSize: 20, lineHeight: 28 },
  3: { fontSize: 17, lineHeight: 25 },
};

const HEADING_DEFAULT = { fontSize: 20, lineHeight: 28 };

function textStyleOf(block: EditorBlock, text: string, quote: string, code: string) {
  if (block.kind === "heading") {
    const size = HEADING_SIZES[block.level ?? 0] ?? HEADING_DEFAULT;
    return { fontSize: size.fontSize, lineHeight: size.lineHeight, letterSpacing: -0.3, color: text };
  }
  if (block.kind === "quote") return { color: quote };
  if (block.kind === "code") return { color: code };
  return { color: text };
}
