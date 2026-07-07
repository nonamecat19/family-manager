import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { organicTheme } from "@fm/theme";

import { ThemeProvider } from "../theme.tsx";
import {
  BlockEditor,
  TITLE_BLOCK,
  type BlockEditorLabels,
  type BlockFocusRequest,
  type ConflictAnswer,
  type EditorBlock,
} from "./BlockEditor.tsx";
import { MarkKind, type RichText } from "./marks.ts";
import { readSelection as readSelectionOf, writeSelection } from "./richDom.ts";

const labels: BlockEditorLabels = {
  bold: "Bold",
  italic: "Italic",
  strike: "Strikethrough",
  code: "Code",
  link: "Link",
  linkAddress: "Link address",
  applyLink: "Apply",
  removeLink: "Remove link",
  undo: "Undo",
  redo: "Redo",
  toolbar: "Formatting",
  title: "Title",
  placeholder: "Write something",
  image: "Photo",
  todo: "To-do",
  insert: "Insert a block",
  moveUp: "Move up",
  moveDown: "Move down",
  keepThis: "Keep this",
  keepOther: "Keep the other",
  keepBoth: "Keep both",
};

interface Row {
  key: string;
  kind: EditorBlock["kind"];
  value: RichText;
  checked?: boolean;
  locked?: boolean;
  conflict?: string;
}

interface Harness {
  rows: () => Row[];
  title: () => string;
  focused: () => number[];
  resolved: () => { index: number; answer: ConflictAnswer }[];
  editors: () => HTMLElement[];
  setTitle: (title: string) => void;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let keys = 0;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  root?.unmount();
  root = null;
  host?.remove();
  host = null;
  delete (window as { pwned?: boolean }).pwned;
});

const nextKey = () => `k${++keys}`;
const plain = (text: string): RichText => ({ text, marks: [] });
const row = (text: string, kind: EditorBlock["kind"] = "paragraph", extra: Partial<Row> = {}): Row => ({ key: nextKey(), kind, value: plain(text), ...extra });

function shiftMarks(rich: RichText, from: number, by: number): RichText["marks"] {
  return rich.marks
    .filter((mark) => mark.end > from)
    .map((mark) => ({ ...mark, start: Math.max(0, mark.start - from) + by, end: mark.end - from + by }));
}

function mount(initial: Row[], options: { editable?: boolean; size?: "compact" | "roomy"; title?: string; titleFocus?: boolean; onTitleFocused?: () => void } = {}): Harness {
  let rows = initial;
  let title = options.title ?? "";
  const focused: number[] = [];
  const resolved: { index: number; answer: ConflictAnswer }[] = [];
  let setTitleOutside: (title: string) => void = () => undefined;
  let nonce = 0;

  function Host() {
    const [state, setState] = useState(initial);
    const [heading, setHeading] = useState(options.title ?? "");
    const [request, setRequest] = useState<BlockFocusRequest | null>(null);
    setTitleOutside = (next) => {
      title = next;
      setHeading(next);
    };
    const commit = (next: Row[], focus?: { index: number; offset: number }) => {
      rows = next;
      setState(next);
      const target = focus ? next[focus.index] : undefined;
      if (focus && target) {
        nonce += 1;
        setRequest({ key: target.key, offset: focus.offset, nonce });
      }
    };
    const blocks: EditorBlock[] = state.map((r) => ({ ...r }));
    const editor = createElement(BlockEditor, {
        title: heading,
        onChangeTitle: (next: string) => {
          title = next;
          setHeading(next);
        },
        blocks,
        editable: options.editable ?? true,
        size: options.size ?? "roomy",
        labels,
        focusRequest: request,
        onPlaced: () => setRequest(null),
        titleFocus: options.titleFocus,
        onTitleFocused: options.onTitleFocused,
        onFocus: (index: number) => focused.push(index),
        onChangeText: (index: number, next: RichText, selection: { start: number; end: number }) => {
          const current = rows[index]!;
          const cut = next.text.indexOf("\n");
          if (cut >= 0) {
            const before: Row = { ...current, value: { text: next.text.slice(0, cut), marks: next.marks.filter((m) => m.start < cut).map((m) => ({ ...m, end: Math.min(m.end, cut) })) } };
            const after: Row = { key: nextKey(), kind: current.kind === "todo" ? "todo" : "paragraph", value: { text: next.text.slice(cut + 1), marks: shiftMarks(next, cut + 1, 0) } };
            commit([...rows.slice(0, index), before, after, ...rows.slice(index + 1)], { index: index + 1, offset: Math.max(0, selection.start - cut - 1) });
            return;
          }
          if (current.kind === "paragraph" && next.text.startsWith("[] ")) {
            const text = next.text.slice(3);
            commit(rows.map((r, i) => (i === index ? { ...r, kind: "todo", value: { text, marks: shiftMarks(next, 3, 0) } } : r)), { index, offset: text.length });
            return;
          }
          commit(rows.map((r, i) => (i === index ? { ...r, value: next } : r)));
        },
        onBackspaceAtStart: (index: number) => {
          if (index === 0) return;
          const previous = rows[index - 1]!;
          const current = rows[index]!;
          const joined: Row = {
            ...previous,
            value: { text: previous.value.text + current.value.text, marks: [...previous.value.marks, ...shiftMarks(current.value, 0, previous.value.text.length)] },
          };
          commit([...rows.slice(0, index - 1), joined, ...rows.slice(index + 1)], { index: index - 1, offset: previous.value.text.length });
        },
        onToggle: (index: number) => commit(rows.map((r, i) => (i === index ? { ...r, checked: !r.checked } : r))),
        onInsert: (index: number) => commit([...rows.slice(0, index + 1), row(""), ...rows.slice(index + 1)], { index: index + 1, offset: 0 }),
        onMove: (index: number, delta: number) => {
          const next = [...rows];
          const [moved] = next.splice(index, 1);
          next.splice(index + delta, 0, moved!);
          commit(next);
        },
        onResolve: (index: number, answer: ConflictAnswer) => {
          resolved.push({ index, answer });
          if (answer === "other") commit(rows.filter((_, i) => i !== index));
          else commit(rows.map((r, i) => (i === index ? { ...r, conflict: undefined } : r)));
        },
      });
    return createElement(ThemeProvider, { theme: organicTheme, children: editor });
  }
  root = createRoot(host!);
  flushSync(() => root!.render(createElement(Host)));
  return {
    rows: () => rows,
    title: () => title,
    focused: () => focused,
    resolved: () => resolved,
    editors: () => Array.from(host!.querySelectorAll<HTMLElement>('[role="textbox"][contenteditable]')),
    setTitle: (next) => flushSync(() => setTitleOutside(next)),
  };
}

async function settle() {
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

async function caretAt(editor: HTMLElement, offset: number) {
  editor.focus();
  writeSelection(editor, { start: offset, end: offset });
  await settle();
}

describe(`BlockEditor on ${server.browser}`, () => {
  it("keeps the caret in place while typing in the middle of a block and when the parent re-renders", async () => {
    const harness = mount([row("перший"), row("другий рядок")]);
    const second = harness.editors()[1]!;
    await caretAt(second, 6);
    await userEvent.keyboard("ий");
    await settle();
    harness.setTitle("Нова назва");
    await settle();
    await userEvent.keyboard("!");
    await settle();
    expect(harness.rows()[1]!.value.text).toBe("другийий! рядок");
    expect(document.activeElement).toBe(harness.editors()[1]);
    expect(readSelectionOf(harness.editors()[1]!)).toEqual({ start: 9, end: 9 });
  });

  it("splits a block on Enter and moves the caret to the start of the new block", async () => {
    const harness = mount([row("голова хвіст")]);
    await caretAt(harness.editors()[0]!, 6);
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["голова", " хвіст"]);
    const [, second] = harness.editors();
    expect(document.activeElement).toBe(second);
    expect(readSelectionOf(second!)).toEqual({ start: 0, end: 0 });
    await userEvent.keyboard("нова");
    await settle();
    expect(harness.rows()[1]!.value.text).toBe("нова хвіст");
  });

  it("joins a block into the previous one on Backspace at its start and puts the caret at the join", async () => {
    const harness = mount([row("один"), row("два")]);
    await caretAt(harness.editors()[1]!, 0);
    await userEvent.keyboard("{Backspace}");
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["одиндва"]);
    const [only] = harness.editors();
    expect(document.activeElement).toBe(only);
    expect(readSelectionOf(only!)).toEqual({ start: 4, end: 4 });
    await userEvent.keyboard("-");
    await settle();
    expect(harness.rows()[0]!.value.text).toBe("один-два");
  });

  it("turns the [] shortcut into a checklist item that ticks by click and by Space, and not when locked", async () => {
    const harness = mount([row(""), row("готово", "todo", { checked: true, locked: true })]);
    await caretAt(harness.editors()[0]!, 0);
    await userEvent.keyboard("[[] квитки");
    await settle();
    expect(harness.rows()[0]).toMatchObject({ kind: "todo", value: { text: "квитки" } });
    const box = host!.querySelector<HTMLElement>('[role="checkbox"][aria-label="квитки"]')!;
    expect(box.getAttribute("aria-checked")).toBe("false");
    box.click();
    await settle();
    expect(harness.rows()[0]!.checked).toBe(true);
    box.focus();
    await userEvent.keyboard(" ");
    await settle();
    expect(harness.rows()[0]!.checked).toBe(false);
    const locked = host!.querySelector<HTMLElement>('[role="checkbox"][aria-label="готово"]')!;
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    locked.click();
    await settle();
    expect(harness.rows()[1]!.checked).toBe(true);
  });

  it("formats inside one block with Ctrl+B and undoes it with Ctrl+Z, leaving the other blocks alone", async () => {
    const harness = mount([row("abc def"), row("other")]);
    const first = harness.editors()[0]!;
    first.focus();
    writeSelection(first, { start: 4, end: 7 });
    await settle();
    await userEvent.keyboard("{Control>}b{/Control}");
    await settle();
    expect(harness.rows()[0]!.value.marks).toEqual([{ type: MarkKind.bold, start: 4, end: 7, url: "" }]);
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();
    expect(harness.rows()[0]!.value.marks).toEqual([]);
    expect(harness.rows()[1]!.value).toEqual(plain("other"));
  });

  it("cleans a paste into the second block and keeps safe formatting", async () => {
    const harness = mount([row("first"), row("")]);
    const second = harness.editors()[1]!;
    await caretAt(second, 0);
    const transfer = new DataTransfer();
    transfer.setData("text/html", '<p>Вставка <b>жирна</b> <a href="javascript:window.pwned=true">bad</a><img src=x onerror="window.pwned=true"></p>');
    transfer.setData("text/plain", "Вставка жирна bad");
    second.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    await settle();
    expect(harness.rows()[1]!.value).toEqual({ text: "Вставка жирна bad", marks: [{ type: MarkKind.bold, start: 8, end: 13, url: "" }] });
    expect(host!.querySelector("img, script, a[href^='javascript']")).toBeNull();
    expect((window as { pwned?: boolean }).pwned).toBeUndefined();
    expect(harness.rows()[0]!.value.text).toBe("first");
  });

  it("commits an IME composition once, in the block that has focus", async () => {
    const harness = mount([row("аб"), row("в")]);
    const first = harness.editors()[0]!;
    await caretAt(first, 2);
    if (server.browser === "chromium") {
      const session = cdp();
      await session.send("Input.imeSetComposition", { text: "ї", selectionStart: 1, selectionEnd: 1 });
      await settle();
      expect(harness.rows()[0]!.value.text).toBe("аб");
      await session.send("Input.insertText", { text: "їжак" });
    } else {
      first.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true }));
      (first.firstChild as Text).data = "абїжак";
      first.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", data: "їжак", isComposing: true, bubbles: true }));
      expect(harness.rows()[0]!.value.text).toBe("аб");
      first.dispatchEvent(new CompositionEvent("compositionend", { data: "їжак", bubbles: true }));
    }
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["абїжак", "в"]);
  });

  it("shows the offline conflict banner on a conflict copy and reports the choice", async () => {
    const harness = mount([row("мій текст"), row("їхній текст", "paragraph", { conflict: "Another version by Olena" })]);
    const banner = host!.querySelector<HTMLElement>('[role="alert"]')!;
    expect(banner.textContent).toContain("Another version by Olena");
    const keepBoth = Array.from(banner.querySelectorAll<HTMLElement>('[role="button"]')).find((el) => el.textContent === "Keep both")!;
    keepBoth.click();
    await settle();
    expect(harness.resolved()).toEqual([{ index: 1, answer: "both" }]);
    expect(host!.querySelector('[role="alert"]')).toBeNull();
  });

  it("keeps each conflict banner bound to its own block after an earlier copy is removed", async () => {
    const harness = mount([
      row("мій"),
      row("перша копія", "paragraph", { conflict: "First copy" }),
      row("між"),
      row("друга копія", "paragraph", { conflict: "Second copy" }),
    ]);
    const banners = () => Array.from(host!.querySelectorAll<HTMLElement>('[role="alert"]'));
    const keepOther = (banner: HTMLElement) => Array.from(banner.querySelectorAll<HTMLElement>('[role="button"]')).find((el) => el.textContent === "Keep the other")!;
    keepOther(banners()[0]!).click();
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["мій", "між", "друга копія"]);
    expect(banners()).toHaveLength(1);
    expect(banners()[0]!.textContent).toContain("Second copy");
    keepOther(banners()[0]!).click();
    await settle();
    expect(harness.resolved()).toEqual([
      { index: 1, answer: "other" },
      { index: 2, answer: "other" },
    ]);
    expect(harness.rows().map((r) => r.value.text)).toEqual(["мій", "між"]);
  });

  it("does not split a block when Enter ends an IME composition", async () => {
    if (server.browser !== "chromium") return;
    const harness = mount([row("аб")]);
    await caretAt(harness.editors()[0]!, 2);
    const session = cdp();
    await session.send("Input.imeSetComposition", { text: "в", selectionStart: 1, selectionEnd: 1 });
    await settle();
    await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
    await session.send("Input.insertText", { text: "в" });
    await settle();
    expect(harness.rows()).toHaveLength(1);
    expect(harness.rows()[0]!.value.text).toBe("абв");
  });

  it("hides the conflict banner, the gutter and editing when the note is read-only", async () => {
    mount([row("текст", "paragraph", { conflict: "Another version" })], { editable: false });
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    expect(host!.querySelector('[aria-label="Insert a block"]')).toBeNull();
    expect(host!.querySelector('[role="textbox"][contenteditable]')!.getAttribute("contenteditable")).toBe("false");
  });

  it("inserts and moves blocks from the gutter, with the first block unable to move up", async () => {
    const harness = mount([row("a"), row("b")]);
    const ups = host!.querySelectorAll<HTMLElement>('[aria-label="Move up"]');
    expect(ups[0]!.getAttribute("aria-disabled")).toBe("true");
    host!.querySelectorAll<HTMLElement>('[aria-label="Move down"]')[0]!.click();
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["b", "a"]);
    host!.querySelectorAll<HTMLElement>('[aria-label="Insert a block"]')[1]!.click();
    await settle();
    expect(harness.rows().map((r) => r.value.text)).toEqual(["b", "a", ""]);
    expect(document.activeElement).toBe(harness.editors()[2]);
  });

  it("reports focus on the title and on each block", async () => {
    const harness = mount([row("a"), row("b")], { size: "compact" });
    expect(host!.querySelector('[aria-label="Insert a block"]')).toBeNull();
    host!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!.focus();
    harness.editors()[1]!.focus();
    await settle();
    expect(harness.focused()).toEqual([TITLE_BLOCK, 1]);
    await userEvent.keyboard("{Control>}a{/Control}");
    await userEvent.keyboard("x");
    await settle();
    expect(harness.rows()[1]!.value.text).toBe("x");
  });

  it("moves focus into a new note's title with its text selected, so typing replaces it", async () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    let placed = 0;
    const harness = mount([row("")], { title: "Untitled note", titleFocus: true, onTitleFocused: () => (placed += 1) });
    await settle();
    const title = host!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!;
    expect(document.activeElement).toBe(title);
    expect([title.selectionStart, title.selectionEnd]).toEqual([0, "Untitled note".length]);
    expect(placed).toBe(1);
    await userEvent.keyboard("Groceries ");
    await settle();
    expect(harness.title()).toBe("Groceries ");
    button.remove();
  });

  it("leaves focus alone when the title is not asked for or the note is read-only", async () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    mount([row("")], { title: "Untitled note", titleFocus: true, editable: false });
    await settle();
    expect(document.activeElement).toBe(button);
    root?.unmount();
    mount([row("")], { title: "Untitled note" });
    await settle();
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it("numbers consecutive numbered blocks and restarts after another kind", async () => {
    mount([row("a", "numbered"), row("b", "numbered"), row("c"), row("d", "numbered")]);
    const numbers = Array.from(host!.querySelectorAll("div"))
      .map((el) => el.textContent ?? "")
      .filter((text) => /^\d\.$/.test(text));
    expect(numbers).toEqual(["1.", "2.", "1."]);
  });
});
