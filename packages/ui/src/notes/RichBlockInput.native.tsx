import { styled } from "nativewind";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { EnrichedTextInput, type EnrichedTextInputInstance } from "react-native-enriched-html";

import { useTheme } from "../theme.tsx";
import { richFromEnrichedHtml, richToEnrichedHtml } from "./enrichedHtml.ts";
import {
  MarkKind,
  activeKinds,
  applyInlineMarkdown,
  diffRange,
  editText,
  fitsMarks,
  isAllowedUrl,
  linkAt,
  sameMarks,
  setLink,
  toggleMark,
  type RichText,
  type Selection,
} from "./marks.ts";
import { RichHistory, type EditKind } from "./richHistory.ts";
import type { RichBlockInputProps } from "./richTypes.ts";

const StyledEnrichedTextInput = styled(EnrichedTextInput, { className: "style" });

function sameRich(left: RichText, right: RichText): boolean {
  return left.text === right.text && sameMarks(left.marks, right.marks);
}

export function RichBlockInput(props: RichBlockInputProps) {
  return props.rich ? <EnrichedBlockInput {...props} /> : <PlainBlockInput {...props} />;
}

function PlainBlockInput({
  value,
  onChange,
  editable,
  accessibilityLabel,
  placeholder,
  className = "",
  textStyle,
  focusRequest = null,
  onPlaced,
  onFocus,
  onBackspaceAtStart,
  testID,
}: RichBlockInputProps) {
  const theme = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const caret = useRef<Selection>({ start: 0, end: 0 });
  const [selection, setSelection] = useState<Selection | undefined>(undefined);
  const placed = useRef(onPlaced);
  placed.current = onPlaced;

  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    setSelection({ start: focusRequest.offset, end: focusRequest.offset });
    const id = setTimeout(() => {
      setSelection(undefined);
      placed.current?.();
    }, 0);
    return () => clearTimeout(id);
  }, [focusRequest]);

  return (
    <TextInput
      ref={input}
      value={value.text}
      onChangeText={(next) => {
        const change = diffRange(value.text, next, caret.current);
        const place = change.start + change.inserted.length;
        onChange(editText(value, next, caret.current), { start: place, end: place });
      }}
      editable={editable}
      multiline
      scrollEnabled={false}
      selection={selection}
      onSelectionChange={(event) => {
        caret.current = event.nativeEvent.selection;
      }}
      onFocus={onFocus}
      onKeyPress={(event) => {
        if (event.nativeEvent.key !== "Backspace") return;
        if (caret.current.start === 0 && caret.current.end === 0) onBackspaceAtStart?.();
      }}
      placeholder={value.text === "" ? placeholder : undefined}
      placeholderTextColor={theme.neutral[600]}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      className={`flex-1 ${className}`}
      style={textStyle}
    />
  );
}

type ToggleKind = typeof MarkKind.bold | typeof MarkKind.italic | typeof MarkKind.strike | typeof MarkKind.code;

const TOOLS: readonly { kind: ToggleKind; glyph: string; label: "bold" | "italic" | "strike" | "code"; className: string }[] = [
  { kind: MarkKind.bold, glyph: "B", label: "bold", className: "font-fig-bold" },
  { kind: MarkKind.italic, glyph: "I", label: "italic", className: "italic" },
  { kind: MarkKind.strike, glyph: "S", label: "strike", className: "line-through" },
  { kind: MarkKind.code, glyph: "</>", label: "code", className: "font-fig-med" },
];

function EnrichedBlockInput({
  value,
  onChange,
  editable,
  accessibilityLabel,
  labels,
  placeholder,
  formatting = true,
  className = "",
  textStyle,
  focusRequest = null,
  onPlaced,
  onFocus,
  onBackspaceAtStart,
  testID,
}: RichBlockInputProps) {
  const theme = useTheme();
  const input = useRef<EnrichedTextInputInstance>(null);
  const model = useRef(value);
  const emitted = useRef<RichText | null>(null);
  const caret = useRef<Selection>({ start: value.text.length, end: value.text.length });
  const history = useRef(new RichHistory());
  const [initial] = useState(() => richToEnrichedHtml(value));
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<Selection>(caret.current);
  const [linkDraft, setLinkDraft] = useState<{ selection: Selection; url: string; invalid: boolean } | null>(null);
  const placed = useRef(onPlaced);
  placed.current = onPlaced;

  const show = (rich: RichText, place: Selection | null) => {
    input.current?.setValue(richToEnrichedHtml(rich));
    if (place) input.current?.setSelection(place.start, place.end);
  };

  useEffect(() => {
    if (sameRich(model.current, value)) return;
    if (!(emitted.current && sameRich(emitted.current, value))) history.current.clear();
    model.current = value;
    const place = { start: Math.min(caret.current.start, value.text.length), end: Math.min(caret.current.end, value.text.length) };
    caret.current = place;
    show(value, focused ? place : null);
  }, [value]);

  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    const offset = Math.min(focusRequest.offset, model.current.text.length);
    caret.current = { start: offset, end: offset };
    input.current?.setSelection(offset, offset);
    placed.current?.();
  }, [focusRequest]);

  const commit = (next: RichText, place: Selection, kind: EditKind, redraw: boolean) => {
    if (sameRich(next, model.current)) return;
    history.current.record({ rich: model.current, selection: caret.current }, kind);
    model.current = next;
    emitted.current = next;
    caret.current = place;
    if (redraw) show(next, place);
    setSelection(place);
    onChange(next, place);
  };

  const restore = (entry: { rich: RichText; selection: Selection } | null) => {
    if (!entry) return;
    model.current = entry.rich;
    emitted.current = entry.rich;
    caret.current = entry.selection;
    show(entry.rich, entry.selection);
    setSelection(entry.selection);
    onChange(entry.rich, entry.selection);
  };

  const onHtml = (html: string) => {
    const decoded = richFromEnrichedHtml(html);
    const overflow = formatting && !fitsMarks(decoded) && decoded.marks.length > model.current.marks.length;
    const next = !formatting ? { text: decoded.text, marks: [] } : overflow ? editText(model.current, decoded.text) : decoded;
    if (sameRich(next, model.current)) return;
    const typed = next.text.length - model.current.text.length;
    const place = { start: caret.current.start + Math.max(typed, 0), end: caret.current.start + Math.max(typed, 0) };
    if (overflow) {
      commit(next, place, "type", true);
      return;
    }
    if (formatting && typed > 0 && !next.text.includes("\n")) {
      const shortcut = applyInlineMarkdown(next, Math.min(place.start, next.text.length));
      if (shortcut) {
        commit(next, place, "type", false);
        commit(shortcut.rich, { start: shortcut.caret, end: shortcut.caret }, "format", true);
        return;
      }
    }
    commit(next, place, typed >= 0 ? "type" : "delete", false);
  };

  const toggle = (kind: ToggleKind) => {
    const range = { start: Math.min(caret.current.start, caret.current.end), end: Math.max(caret.current.start, caret.current.end) };
    if (range.start === range.end) return;
    commit(toggleMark(model.current, range, kind), range, "format", true);
  };

  const openLink = () => {
    const range = { start: Math.min(caret.current.start, caret.current.end), end: Math.max(caret.current.start, caret.current.end) };
    const existing = linkAt(model.current, range);
    const target = range.start === range.end && existing ? { start: existing.start, end: existing.end } : range;
    if (target.start === target.end) return;
    setLinkDraft({ selection: target, url: existing?.url ?? "", invalid: false });
  };

  const applyLink = (remove = false) => {
    if (!linkDraft) return;
    const url = remove ? "" : linkDraft.url.trim();
    if (url !== "" && !isAllowedUrl(url)) {
      setLinkDraft({ ...linkDraft, invalid: true });
      return;
    }
    setLinkDraft(null);
    commit(setLink(model.current, linkDraft.selection, url), linkDraft.selection, "format", true);
  };

  const active = activeKinds(model.current, selection);
  const toolbar = editable && formatting && (focused || linkDraft !== null);

  return (
    <View className="flex-1">
      {toolbar ? (
        <View accessibilityRole="toolbar" accessibilityLabel={labels.toolbar} className="mb-1 flex-row flex-wrap items-center gap-0.5 self-start rounded-xl border p-0.5"
          style={{ borderColor: theme.divider, backgroundColor: theme.surface }}>
          {linkDraft ? (
            <>
              <TextInput
                autoFocus
                value={linkDraft.url}
                onChangeText={(url) => setLinkDraft({ ...linkDraft, url, invalid: false })}
                onSubmitEditing={() => applyLink()}
                accessibilityLabel={labels.linkAddress}
                placeholderTextColor={theme.neutral[600]}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                className="min-w-[180px] rounded-lg px-2 py-1 font-fig text-13"
                style={{ backgroundColor: theme.bg, color: theme.text, borderWidth: linkDraft.invalid ? 1 : 0, borderColor: theme.danger }}
              />
              <ToolButton label={labels.applyLink} onPress={() => applyLink()}>
                <Text className="font-fig-semi text-13" style={{ color: theme.accent[800] }}>{labels.applyLink}</Text>
              </ToolButton>
              {linkAt(model.current, linkDraft.selection) ? (
                <ToolButton label={labels.removeLink} onPress={() => applyLink(true)}>
                  <Text className="font-fig text-13" style={{ color: theme.neutral[700] }}>{labels.removeLink}</Text>
                </ToolButton>
              ) : null}
            </>
          ) : (
            <>
              {TOOLS.map((tool) => (
                <ToolButton key={tool.kind} label={labels[tool.label]} active={active.has(tool.kind)} onPress={() => toggle(tool.kind)}>
                  <Text className={`font-fig text-14 ${tool.className}`} style={{ color: theme.text }}>{tool.glyph}</Text>
                </ToolButton>
              ))}
              <ToolButton label={labels.link} active={linkAt(model.current, selection) !== null} onPress={openLink}>
                <Text className="font-fig text-14 underline" style={{ color: theme.text }}>{labels.link}</Text>
              </ToolButton>
              <ToolButton
                label={labels.undo}
                disabled={!history.current.canUndo}
                onPress={() => restore(history.current.undo({ rich: model.current, selection: caret.current }))}
              >
                <Text className="font-fig text-13" style={{ color: theme.text }}>{labels.undo}</Text>
              </ToolButton>
            </>
          )}
        </View>
      ) : null}
      <StyledEnrichedTextInput
        ref={input}
        defaultValue={initial}
        editable={editable}
        placeholder={placeholder}
        placeholderTextColor={theme.neutral[600]}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        scrollEnabled={false}
        submitBehavior="newline"
        useHtmlNormalizer
        textShortcuts={[]}
        linkRegex={null}
        className={`flex-1 ${className}`}
        style={textStyle}
        htmlStyle={{ a: { color: theme.accent[800], textDecorationLine: "underline" }, code: { color: theme.accent[800], backgroundColor: theme.surface } }}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => setFocused(false)}
        onChangeSelection={(event) => {
          const next = { start: event.nativeEvent.start, end: event.nativeEvent.end };
          caret.current = next;
          setSelection(next);
        }}
        onChangeHtml={(event) => onHtml(event.nativeEvent.value)}
        onKeyPress={(event) => {
          if (event.nativeEvent.key !== "Backspace") return;
          if (caret.current.start === 0 && caret.current.end === 0) onBackspaceAtStart?.();
        }}
      />
    </View>
  );
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={`min-w-[32px] items-center rounded-lg px-1.5 py-1 ${disabled ? "opacity-40" : ""}`}
      style={{ backgroundColor: active ? theme.accentSoft : undefined }}
    >
      {children}
    </Pressable>
  );
}
