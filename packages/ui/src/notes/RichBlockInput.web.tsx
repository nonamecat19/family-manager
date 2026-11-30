import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import {
  MarkKind,
  activeKinds,
  applyInlineMarkdown,
  editText,
  diffRange,
  insertRich,
  isAllowedUrl,
  linkAt,
  removeMark,
  replaceRange,
  sameMarks,
  setLink,
  toggleMark,
  type RichText,
  type Selection,
} from "./marks.ts";
import { richFromClipboard, richFromHtml, richFromPlain } from "./pasteHtml.ts";
import { readSelection, rangeOffsets, renderRich, textOf, writeSelection } from "./richDom.ts";
import { RichHistory, type EditKind } from "./richHistory.ts";
import { useTheme } from "../theme.tsx";
import type { RichBlockInputProps } from "./richTypes.ts";

type ToggleKind = typeof MarkKind.bold | typeof MarkKind.italic | typeof MarkKind.strike | typeof MarkKind.code;

const BUTTONS: readonly { kind: ToggleKind; glyph: string; label: "bold" | "italic" | "strike" | "code"; className: string }[] = [
  { kind: MarkKind.bold, glyph: "B", label: "bold", className: "font-bold" },
  { kind: MarkKind.italic, glyph: "I", label: "italic", className: "italic" },
  { kind: MarkKind.strike, glyph: "S", label: "strike", className: "line-through" },
  { kind: MarkKind.code, glyph: "</>", label: "code", className: "font-mono" },
];

function sameRich(left: RichText, right: RichText): boolean {
  return left.text === right.text && sameMarks(left.marks, right.marks);
}

function collapsed(selection: Selection): boolean {
  return selection.start === selection.end;
}

function ordered(selection: Selection): Selection {
  return { start: Math.min(selection.start, selection.end), end: Math.max(selection.start, selection.end) };
}

function previousBoundary(text: string, offset: number): number {
  if (offset <= 0) return 0;
  const low = text.charCodeAt(offset - 1);
  const high = text.charCodeAt(offset - 2);
  return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? offset - 2 : offset - 1;
}

function nextBoundary(text: string, offset: number): number {
  if (offset >= text.length) return text.length;
  const high = text.charCodeAt(offset);
  const low = text.charCodeAt(offset + 1);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? offset + 2 : offset + 1;
}

function wordBackward(text: string, offset: number): number {
  const match = /[\p{L}\p{N}_'ʼ’]*\s*$/u.exec(text.slice(0, offset));
  const length = match?.[0].length ?? 0;
  return length > 0 ? offset - length : previousBoundary(text, offset);
}

function wordForward(text: string, offset: number): number {
  const match = /^\s*[\p{L}\p{N}_'ʼ’]*/u.exec(text.slice(offset));
  const length = match?.[0].length ?? 0;
  return length > 0 ? offset + length : nextBoundary(text, offset);
}

const DELETIONS = new Set([
  "deleteContentBackward",
  "deleteContentForward",
  "deleteWordBackward",
  "deleteWordForward",
  "deleteSoftLineBackward",
  "deleteSoftLineForward",
  "deleteHardLineBackward",
  "deleteHardLineForward",
  "deleteEntireSoftLine",
  "deleteByCut",
  "deleteContent",
]);

const COMPOSITION = new Set(["insertCompositionText", "deleteCompositionText", "insertFromComposition"]);

export function RichBlockInput({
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
  const editor = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const model = useRef(value);
  const rendered = useRef<RichText | null>(null);
  const emitted = useRef<RichText | null>(null);
  const caret = useRef<Selection>({ start: value.text.length, end: value.text.length });
  const composing = useRef<{ rich: RichText; selection: Selection } | null>(null);
  const history = useRef(new RichHistory());
  const exit = useRef<{ at: number; type: number } | null>(null);
  const callbacks = useRef({ onChange, onBackspaceAtStart, onPlaced, onFocus, formatting, editable });
  callbacks.current = { onChange, onBackspaceAtStart, onPlaced, onFocus, formatting, editable };

  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState<Selection>(caret.current);
  const [linkDraft, setLinkDraft] = useState<{ selection: Selection; url: string; invalid: boolean } | null>(null);

  const paint = (rich: RichText, place: Selection | null) => {
    const root = editor.current;
    if (!root) return;
    if (!rendered.current || !sameRich(rendered.current, rich)) {
      renderRich(root, rich);
      rendered.current = rich;
    }
    if (place && root.ownerDocument.activeElement === root) writeSelection(root, place);
  };

  useLayoutEffect(() => {
    if (composing.current) return;
    if (rendered.current && sameRich(rendered.current, value) && sameRich(model.current, value)) return;
    if (!sameRich(model.current, value) && !(emitted.current && sameRich(emitted.current, value))) {
      history.current.clear();
    }
    model.current = value;
    const clamped = {
      start: Math.min(caret.current.start, value.text.length),
      end: Math.min(caret.current.end, value.text.length),
    };
    caret.current = clamped;
    paint(value, clamped);
  }, [value]);

  useEffect(() => {
    if (!focusRequest) return;
    const root = editor.current;
    if (!root) return;
    root.focus();
    const offset = Math.min(focusRequest.offset, model.current.text.length);
    caret.current = { start: offset, end: offset };
    writeSelection(root, caret.current);
    callbacks.current.onPlaced?.();
  }, [focusRequest]);

  const currentSelection = (): Selection => {
    const root = editor.current;
    const read = root ? readSelection(root) : null;
    return read ?? caret.current;
  };

  const commit = (next: RichText, place: Selection, kind: EditKind, typed = "") => {
    if (sameRich(next, model.current)) {
      caret.current = place;
      paint(next, place);
      return;
    }
    history.current.record({ rich: model.current, selection: caret.current }, kind, typed);
    model.current = next;
    caret.current = place;
    emitted.current = next;
    paint(next, place);
    setSelection(place);
    callbacks.current.onChange(next, place);
  };

  const restore = (entry: { rich: RichText; selection: Selection } | null) => {
    if (!entry) return;
    model.current = entry.rich;
    caret.current = entry.selection;
    emitted.current = entry.rich;
    paint(entry.rich, entry.selection);
    setSelection(entry.selection);
    callbacks.current.onChange(entry.rich, entry.selection);
  };

  const undo = () => restore(history.current.undo({ rich: model.current, selection: caret.current }));
  const redo = () => restore(history.current.redo({ rich: model.current, selection: caret.current }));

  const insert = (range: Selection, inserted: string, kind: EditKind) => {
    const { start, end } = ordered(range);
    let next = replaceRange(model.current, start, end, inserted);
    let place = start + inserted.length;
    const leaving = exit.current;
    exit.current = null;
    if (leaving && start === end && start === leaving.at) next = removeMark(next, { start, end: place }, leaving.type);
    if (kind === "type" && callbacks.current.formatting && inserted !== "\n") {
      const shortcut = applyInlineMarkdown(next, place);
      if (shortcut) {
        commit(next, { start: place, end: place }, kind, inserted);
        next = shortcut.rich;
        place = shortcut.caret;
        commit(next, { start: place, end: place }, "format");
        exit.current = { at: place, type: shortcut.type };
        return;
      }
    }
    commit(next, { start: place, end: place }, kind, inserted);
  };

  const liveSelection = (): Selection => {
    const read = currentSelection();
    caret.current = read;
    return read;
  };

  const toggle = (kind: ToggleKind) => {
    const range = ordered(liveSelection());
    if (collapsed(range)) return;
    commit(toggleMark(model.current, range, kind), range, "format");
  };

  const openLink = (): boolean => {
    const range = ordered(liveSelection());
    const existing = linkAt(model.current, range);
    const target = collapsed(range) && existing ? { start: existing.start, end: existing.end } : range;
    if (collapsed(target)) return false;
    setLinkDraft({ selection: target, url: existing?.url ?? "", invalid: false });
    return true;
  };

  const applyLink = (remove = false) => {
    if (!linkDraft) return;
    const url = remove ? "" : linkDraft.url.trim();
    if (url !== "" && !isAllowedUrl(url)) {
      setLinkDraft({ ...linkDraft, invalid: true });
      return;
    }
    setLinkDraft(null);
    editor.current?.focus();
    commit(setLink(model.current, linkDraft.selection, url), linkDraft.selection, "format");
  };

  useEffect(() => {
    const root = editor.current;
    if (!root) return;
    const document = root.ownerDocument;

    const onBeforeInput = (event: InputEvent) => {
      if (!callbacks.current.editable) {
        event.preventDefault();
        return;
      }
      if (COMPOSITION.has(event.inputType) || composing.current) return;
      const selected = currentSelection();
      const ranges = event.getTargetRanges?.() ?? [];
      const first = ranges[0];
      const target = first ? rangeOffsets(root, first) : null;
      const type = event.inputType;
      if (type === "insertText" || type === "insertReplacementText") {
        event.preventDefault();
        const data = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
        insert(type === "insertReplacementText" && target ? target : selected, data, type === "insertText" ? "type" : "other");
        return;
      }
      if (type === "insertParagraph" || type === "insertLineBreak") {
        event.preventDefault();
        insert(selected, "\n", "other");
        return;
      }
      if (type === "historyUndo") {
        event.preventDefault();
        undo();
        return;
      }
      if (type === "historyRedo") {
        event.preventDefault();
        redo();
        return;
      }
      if (type === "formatBold" || type === "formatItalic" || type === "formatStrikeThrough") {
        event.preventDefault();
        if (!callbacks.current.formatting) return;
        toggle(type === "formatBold" ? MarkKind.bold : type === "formatItalic" ? MarkKind.italic : MarkKind.strike);
        return;
      }
      if (DELETIONS.has(type)) {
        event.preventDefault();
        const text = model.current.text;
        const backward = type.endsWith("Backward");
        if (backward && collapsed(selected) && selected.start === 0) {
          callbacks.current.onBackspaceAtStart?.();
          return;
        }
        let range = target && !collapsed(target) ? ordered(target) : ordered(selected);
        if (collapsed(range)) {
          if (type === "deleteContentBackward") range = { start: previousBoundary(text, range.start), end: range.end };
          else if (type === "deleteContentForward") range = { start: range.start, end: nextBoundary(text, range.end) };
          else if (type === "deleteWordBackward") range = { start: wordBackward(text, range.start), end: range.end };
          else if (type === "deleteWordForward") range = { start: range.start, end: wordForward(text, range.end) };
          else if (backward) range = { start: 0, end: range.end };
          else if (type.endsWith("Forward")) range = { start: range.start, end: text.length };
        }
        if (collapsed(range)) return;
        commit(replaceRange(model.current, range.start, range.end, ""), { start: range.start, end: range.start }, "delete");
        return;
      }
      event.preventDefault();
    };

    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data || !callbacks.current.editable) return;
      const plain = data.getData("text/plain");
      const html = data.getData("text/html");
      if (plain === "" && html === "") return;
      event.preventDefault();
      let piece = callbacks.current.formatting ? richFromClipboard(html, plain) : richFromPlain(plain);
      if (piece.text === "" && html !== "") piece = { text: richFromHtml(html).text, marks: [] };
      const range = ordered(currentSelection());
      const next = insertRich(model.current, range, piece);
      const place = range.start + piece.text.length;
      commit(next, { start: place, end: place }, "paste");
    };

    const onDrop = (event: DragEvent) => {
      if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) return;
      event.preventDefault();
    };

    const onCompositionStart = () => {
      composing.current = { rich: model.current, selection: ordered(currentSelection()) };
    };

    const onCompositionEnd = () => {
      const started = composing.current;
      composing.current = null;
      if (!started) return;
      const text = textOf(root);
      rendered.current = null;
      if (text === started.rich.text) {
        paint(model.current, caret.current);
        return;
      }
      const change = diffRange(started.rich.text, text, started.selection);
      const next = editText(started.rich, text, started.selection);
      const place = change.start + change.inserted.length;
      model.current = started.rich;
      caret.current = started.selection;
      commit(next, { start: place, end: place }, "type", change.inserted);
      paint(model.current, caret.current);
    };

    const onInput = () => {
      if (composing.current) return;
      const text = textOf(root);
      if (text === model.current.text) return;
      const change = diffRange(model.current.text, text, caret.current);
      const next = editText(model.current, text, caret.current);
      rendered.current = null;
      const place = change.start + change.inserted.length;
      commit(next, { start: place, end: place }, "other");
      paint(model.current, caret.current);
    };

    const onSelectionChange = () => {
      if (composing.current) return;
      const read = readSelection(root);
      if (!read) return;
      caret.current = read;
      setSelection(read);
    };

    root.addEventListener("beforeinput", onBeforeInput);
    root.addEventListener("paste", onPaste);
    root.addEventListener("drop", onDrop);
    root.addEventListener("compositionstart", onCompositionStart);
    root.addEventListener("compositionend", onCompositionEnd);
    root.addEventListener("input", onInput);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      root.removeEventListener("beforeinput", onBeforeInput);
      root.removeEventListener("paste", onPaste);
      root.removeEventListener("drop", onDrop);
      root.removeEventListener("compositionstart", onCompositionStart);
      root.removeEventListener("compositionend", onCompositionEnd);
      root.removeEventListener("input", onInput);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (composing.current || event.nativeEvent.isComposing) return;
    if (event.key === "Backspace" && editable && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const selected = currentSelection();
      if (selected.start === 0 && selected.end === 0) {
        event.preventDefault();
        callbacks.current.onBackspaceAtStart?.();
      }
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier || event.altKey) return;
    const code = event.nativeEvent.code;
    const key = event.key.toLowerCase();
    const is = (letter: string) => code === `Key${letter.toUpperCase()}` || key === letter;
    if (is("z")) {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (is("y")) {
      event.preventDefault();
      redo();
      return;
    }
    if (!editable || !formatting) return;
    if (is("b") && !event.shiftKey) {
      event.preventDefault();
      toggle(MarkKind.bold);
    } else if (is("i") && !event.shiftKey) {
      event.preventDefault();
      toggle(MarkKind.italic);
    } else if (is("x") && event.shiftKey) {
      event.preventDefault();
      toggle(MarkKind.strike);
    } else if (is("k") && !event.shiftKey) {
      if (openLink()) event.preventDefault();
    }
  };

  const active = activeKinds(model.current, selection);
  const hasSelection = !collapsed(selection);
  const toolbar = editable && formatting && focused && (hasSelection || linkDraft !== null);
  const currentLink = linkAt(model.current, selection);

  return (
    <div
      ref={wrapper}
      className="relative flex-1"
      style={{ color: theme.text, ["--rich-link" as string]: theme.accent[800] }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!wrapper.current?.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
          setLinkDraft(null);
        }
      }}
    >
      {toolbar ? (
        <div
          role="toolbar"
          aria-label={labels.toolbar}
          className="absolute bottom-full left-0 z-10 mb-1 flex flex-row items-center gap-0.5 rounded-xl border p-0.5 shadow-xs"
          style={{ borderColor: theme.divider, backgroundColor: theme.surface }}
          onMouseDown={(event) => {
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
          }}
        >
          {linkDraft ? (
            <>
              <input
                type="url"
                autoFocus
                value={linkDraft.url}
                aria-label={labels.linkAddress}
                aria-invalid={linkDraft.invalid}
                className="w-[220px] rounded-lg px-2 py-1 font-fig text-13 outline-hidden"
                style={{ backgroundColor: theme.bg, color: theme.text, borderStyle: "solid", borderWidth: linkDraft.invalid ? 1 : 0, borderColor: theme.danger }}
                onChange={(event) => setLinkDraft({ ...linkDraft, url: event.target.value, invalid: false })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    applyLink();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setLinkDraft(null);
                    editor.current?.focus();
                    if (editor.current) writeSelection(editor.current, caret.current);
                  }
                }}
              />
              <button type="button" className="rounded-lg px-2 py-1 font-fig-semi text-13" style={{ color: theme.accent[800] }} onClick={() => applyLink()}>
                {labels.applyLink}
              </button>
              {linkAt(model.current, linkDraft.selection) ? (
                <button type="button" className="rounded-lg px-2 py-1 font-fig text-13" style={{ color: theme.neutral[700] }} onClick={() => applyLink(true)}>
                  {labels.removeLink}
                </button>
              ) : null}
            </>
          ) : (
            <>
              {BUTTONS.map((button) => (
                <button
                  key={button.kind}
                  type="button"
                  aria-label={labels[button.label]}
                  aria-pressed={active.has(button.kind)}
                  className={`min-w-[30px] rounded-lg px-1.5 py-1 font-fig text-14 ${button.className}`}
                  style={{ color: theme.text, backgroundColor: active.has(button.kind) ? theme.accentSoft : undefined }}
                  onClick={() => toggle(button.kind)}
                >
                  {button.glyph}
                </button>
              ))}
              <button
                type="button"
                aria-label={labels.link}
                aria-pressed={currentLink !== null}
                className="min-w-[30px] rounded-lg px-1.5 py-1 font-fig text-14 underline"
                style={{ color: theme.text, backgroundColor: currentLink ? theme.accentSoft : undefined }}
                onClick={openLink}
              >
                {"\u{1F517}"}
              </button>
            </>
          )}
        </div>
      ) : null}
      {value.text === "" && placeholder ? (
        <div aria-hidden className={`pointer-events-none absolute left-0 top-0 ${className}`} style={{ ...textStyle, color: theme.muted }}>
          {placeholder}
        </div>
      ) : null}
      <div
        ref={editor}
        role="textbox"
        aria-multiline="true"
        aria-label={accessibilityLabel}
        aria-readonly={!editable}
        tabIndex={0}
        contentEditable={editable}
        suppressContentEditableWarning
        data-testid={testID}
        className={`min-h-[1em] whitespace-pre-wrap break-words outline-hidden ${className}`}
        style={textStyle}
        onKeyDown={onKeyDown}
        onFocus={() => callbacks.current.onFocus?.()}
      />
    </div>
  );
}
