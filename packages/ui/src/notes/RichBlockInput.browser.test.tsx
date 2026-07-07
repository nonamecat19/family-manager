import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { organicTheme } from "@fm/theme";

import { ThemeProvider } from "../theme.tsx";
import { MarkKind, type InlineMark, type RichText, type Selection } from "./marks.ts";
import { RichBlockInput } from "./RichBlockInput.web.tsx";
import { richFromClipboard, richFromHtml } from "./pasteHtml.ts";
import { writeSelection } from "./richDom.ts";
import type { RichBlockLabels } from "./richTypes.ts";

const labels: RichBlockLabels = {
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
};

interface Harness {
  value: () => RichText;
  changes: { rich: RichText; selection: Selection }[];
  backspaces: () => number;
  editor: HTMLElement;
  set: (rich: RichText) => void;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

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

function mount(initial: RichText, options: { formatting?: boolean } = {}): Harness {
  let current = initial;
  let backspaces = 0;
  let setter: (rich: RichText) => void = () => undefined;
  const changes: { rich: RichText; selection: Selection }[] = [];
  function Host() {
    const [value, setValue] = useState(initial);
    setter = (rich) => {
      current = rich;
      setValue(rich);
    };
    const input = createElement(RichBlockInput, {
      value,
      editable: true,
      accessibilityLabel: "Block",
      labels,
      formatting: options.formatting ?? true,
      placeholder: "Write",
      onChange: (rich: RichText, selection: Selection) => {
        changes.push({ rich, selection });
        current = rich;
        setValue(rich);
      },
      onBackspaceAtStart: () => {
        backspaces += 1;
      },
    });
    return createElement(ThemeProvider, { theme: organicTheme, children: input });
  }
  root = createRoot(host!);
  flushSync(() => root!.render(createElement(Host)));
  const editor = host!.querySelector<HTMLElement>('[role="textbox"]')!;
  return {
    value: () => current,
    changes,
    backspaces: () => backspaces,
    editor,
    set: (rich) => flushSync(() => setter(rich)),
  };
}

async function settle() {
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

async function select(harness: Harness, start: number, end: number) {
  harness.editor.focus();
  writeSelection(harness.editor, { start, end });
  await settle();
}

const bold = (start: number, end: number): InlineMark => ({ type: MarkKind.bold, start, end, url: "" });
const italic = (start: number, end: number): InlineMark => ({ type: MarkKind.italic, start, end, url: "" });
const link = (start: number, end: number, url: string): InlineMark => ({ type: MarkKind.link, start, end, url });

function paste(target: HTMLElement, data: Record<string, string>) {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
  const event = new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe(`RichBlockInput on ${server.browser}`, () => {
  it("types Ukrainian text with an apostrophe and keeps the DOM in step with the model", async () => {
    const harness = mount({ text: "", marks: [] });
    await select(harness, 0, 0);
    await userEvent.keyboard("Привіт, мʼята");
    await settle();
    expect(harness.value()).toEqual({ text: "Привіт, мʼята", marks: [] });
    expect(harness.editor.textContent).toBe("Привіт, мʼята");
  });

  it("toggles bold, italic and strikethrough with the keyboard, by key code so a Ukrainian layout works", async () => {
    const harness = mount({ text: "один два три", marks: [] });
    await select(harness, 5, 8);
    await userEvent.keyboard("{Control>}b{/Control}");
    await settle();
    expect(harness.value().marks).toEqual([bold(5, 8)]);
    expect(harness.editor.querySelector("strong")?.textContent).toBe("два");
    harness.editor.dispatchEvent(new KeyboardEvent("keydown", { key: "ш", code: "KeyI", ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(harness.value().marks).toEqual([bold(5, 8), italic(5, 8)]);
    await userEvent.keyboard("{Control>}b{/Control}");
    await settle();
    expect(harness.value().marks).toEqual([italic(5, 8)]);
  });

  it("formats the selection made just before the shortcut, before selectionchange arrives", async () => {
    const harness = mount({ text: "один два три", marks: [] });
    await select(harness, 0, 4);
    writeSelection(harness.editor, { start: 5, end: 8 });
    harness.editor.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(harness.value().marks).toEqual([bold(5, 8)]);
    writeSelection(harness.editor, { start: 9, end: 12 });
    harness.editor.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    const address = document.querySelector<HTMLInputElement>('input[aria-label="Link address"]')!;
    address.focus();
    await userEvent.keyboard("https://example.org{Enter}");
    await settle();
    expect(harness.value().marks).toEqual([bold(5, 8), link(9, 12, "https://example.org")]);
  });

  it("moves marks when text is typed before, inside and after them", async () => {
    const harness = mount({ text: "ab bold cd", marks: [bold(3, 7)] });
    await select(harness, 0, 0);
    await userEvent.keyboard("XY");
    await settle();
    expect(harness.value().marks).toEqual([bold(5, 9)]);
    await select(harness, 7, 7);
    await userEvent.keyboard("ж");
    await settle();
    expect(harness.value()).toEqual({ text: "XYab boжld cd", marks: [bold(5, 10)] });
    await select(harness, 10, 10);
    await userEvent.keyboard("!");
    await settle();
    expect(harness.value()).toEqual({ text: "XYab boжld! cd", marks: [bold(5, 11)] });
    await select(harness, 4, 7);
    await userEvent.keyboard("{Backspace}");
    await settle();
    expect(harness.value()).toEqual({ text: "XYabжld! cd", marks: [bold(4, 8)] });
  });

  it("turns Markdown typing into marks and keeps the caret after the result", async () => {
    const harness = mount({ text: "", marks: [] });
    await select(harness, 0, 0);
    await userEvent.keyboard("це **жирне** і _нахилене_ та [[сайт](https://example.com)");
    await settle();
    expect(harness.value().text).toBe("це жирне і нахилене та сайт");
    expect(harness.value().marks).toEqual([bold(3, 8), italic(11, 19), link(23, 27, "https://example.com")]);
  });

  it("adds a link with Ctrl+K, refuses a javascript: address and removes the link again", async () => {
    const harness = mount({ text: "see docs", marks: [] });
    await select(harness, 4, 8);
    await userEvent.keyboard("{Control>}k{/Control}");
    await settle();
    const address = host!.querySelector<HTMLInputElement>('input[aria-label="Link address"]')!;
    expect(address).not.toBeNull();
    await userEvent.fill(address, "javascript:alert(1)");
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(address.getAttribute("aria-invalid")).toBe("true");
    expect(harness.value().marks).toEqual([]);
    await userEvent.fill(address, "https://example.com/a?b=1");
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(harness.value().marks).toEqual([link(4, 8, "https://example.com/a?b=1")]);
    const anchor = harness.editor.querySelector("a")!;
    expect(anchor.getAttribute("href")).toBe("https://example.com/a?b=1");
    expect(anchor.getAttribute("rel")).toContain("noopener");
    await select(harness, 5, 5);
    await userEvent.keyboard("{Control>}k{/Control}");
    await settle();
    const remove = [...host!.querySelectorAll("button")].find((button) => button.textContent === "Remove link")!;
    remove.click();
    await settle();
    expect(harness.value().marks).toEqual([]);
  });

  it("undoes and redoes typing and formatting, restoring the marks", async () => {
    const harness = mount({ text: "abc", marks: [] });
    await select(harness, 0, 3);
    await userEvent.keyboard("{Control>}b{/Control}");
    await settle();
    await select(harness, 3, 3);
    await userEvent.keyboard(" def");
    await settle();
    expect(harness.value()).toEqual({ text: "abc def", marks: [bold(0, 7)] });
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();
    expect(harness.value().text).toBe("abc ");
    await userEvent.keyboard("{Control>}z{/Control}");
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();
    expect(harness.value()).toEqual({ text: "abc", marks: [] });
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await settle();
    expect(harness.value()).toEqual({ text: "abc", marks: [bold(0, 3)] });
    expect(harness.editor.querySelector("strong")?.textContent).toBe("abc");
  });

  it("keeps a backwards selection when the same text arrives again as a new value", async () => {
    const harness = mount({ text: "Hello brave world", marks: [] });
    await select(harness, 17, 17);
    for (let i = 0; i < 3; i++) await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    await settle();
    harness.set({ text: "Hello brave world", marks: [] });
    await settle();
    for (let i = 0; i < 2; i++) await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    await settle();
    expect(window.getSelection()?.toString()).toBe("world");
  });

  it("asks the editor to split on Enter and to join on Backspace at the start", async () => {
    const harness = mount({ text: "head tail", marks: [bold(2, 7)] });
    await select(harness, 4, 4);
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(harness.changes.at(-1)?.rich).toEqual({ text: "head\n tail", marks: [bold(2, 8)] });
    expect(harness.changes.at(-1)?.selection).toEqual({ start: 5, end: 5 });
    harness.set({ text: "tail", marks: [] });
    await select(harness, 0, 0);
    await userEvent.keyboard("{Backspace}");
    await settle();
    expect(harness.backspaces()).toBe(1);
    expect(harness.value().text).toBe("tail");
  });

  it("cleans pasted HTML: keeps b, strong, i, em, s, code and safe links, drops everything else", async () => {
    const harness = mount({ text: "", marks: [] });
    await select(harness, 0, 0);
    const html = [
      '<meta charset="utf-8"><style>p{color:red}</style>',
      '<p>Привіт <b>жирний</b> <em>нахил</em> <s>закреслено</s> <code>код</code> <u>підкреслено</u> ',
      '<a href="https://example.com">safe</a> <a href="javascript:window.pwned=true">evil</a> ',
      '<a href=" JaVaScRiPt:window.pwned=true">evil2</a> <a href="data:text/html,x">data</a> ',
      '<img src="x" onerror="window.pwned=true"><script>window.pwned=true</script>',
      '<span onclick="window.pwned=true" style="font-weight:bold">span</span> ',
      '<b style="font-weight:normal" id="docs-internal-guid-1">docs</b></p>',
    ].join("");
    const event = paste(harness.editor, { "text/html": html, "text/plain": "Привіт жирний нахил закреслено код підкреслено safe evil evil2 data span docs" });
    await settle();
    expect(event.defaultPrevented).toBe(true);
    const value = harness.value();
    expect(value.text).toBe("Привіт жирний нахил закреслено код підкреслено safe evil evil2 data span docs");
    expect(value.marks).toEqual([
      bold(7, 13),
      italic(14, 19),
      { type: MarkKind.strike, start: 20, end: 30, url: "" },
      { type: MarkKind.code, start: 31, end: 34, url: "" },
      link(47, 51, "https://example.com"),
    ]);
    expect(harness.editor.querySelector("script, img, style, span, u, [onerror], [onclick], :not(a)[style]")).toBeNull();
    for (const anchor of harness.editor.querySelectorAll("a")) {
      expect(anchor.getAttribute("href")).toMatch(/^https:/);
      expect(anchor.getAttribute("style")).toBe("color: var(--rich-link, inherit); text-decoration-line: underline;");
    }
    await settle();
    expect((window as { pwned?: boolean }).pwned).toBeUndefined();
  });

  it("pastes plain text with paragraphs as newlines and leaves file pastes to the page", async () => {
    const harness = mount({ text: "ab", marks: [] });
    await select(harness, 1, 1);
    paste(harness.editor, { "text/plain": "x\r\ny" });
    await settle();
    expect(harness.value().text).toBe("ax\nyb");
    const files = new DataTransfer();
    files.items.add(new File(["1"], "a.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true });
    harness.editor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("drops marks from a paste into a block without formatting", async () => {
    const harness = mount({ text: "", marks: [] }, { formatting: false });
    await select(harness, 0, 0);
    paste(harness.editor, { "text/html": "<b>x</b>" });
    await settle();
    expect(harness.value()).toEqual({ text: "x", marks: [] });
  });

  it("commits a Ukrainian IME composition once, at its end", async () => {
    const harness = mount({ text: "аб", marks: [bold(0, 2)] });
    await select(harness, 2, 2);
    if (server.browser === "chromium") {
      const session = cdp();
      await session.send("Input.imeSetComposition", { text: "ї", selectionStart: 1, selectionEnd: 1 });
      await settle();
      expect(harness.changes).toHaveLength(0);
      await session.send("Input.imeSetComposition", { text: "їж", selectionStart: 2, selectionEnd: 2 });
      await session.send("Input.insertText", { text: "їжак" });
    } else {
      harness.editor.dispatchEvent(new CompositionEvent("compositionstart", { data: "", bubbles: true }));
      const text = harness.editor.querySelector("strong")!.firstChild as Text;
      text.data = "абїжак";
      harness.editor.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", data: "їжак", isComposing: true, bubbles: true }));
      expect(harness.changes).toHaveLength(0);
      harness.editor.dispatchEvent(new CompositionEvent("compositionend", { data: "їжак", bubbles: true }));
    }
    await settle();
    expect(harness.value()).toEqual({ text: "абїжак", marks: [bold(0, 6)] });
    expect(harness.changes).toHaveLength(1);
    expect(harness.editor.textContent).toBe("абїжак");
  });

  it("renders stored marks safely, even a link url that was never validated", async () => {
    const harness = mount({
      text: "a <img src=x onerror=window.pwned=true> b",
      marks: [link(0, 1, "javascript:window.pwned=true"), bold(2, 5)],
    });
    await settle();
    expect(harness.editor.querySelector("img, a")).toBeNull();
    expect(harness.editor.textContent).toBe("a <img src=x onerror=window.pwned=true> b");
    expect((window as { pwned?: boolean }).pwned).toBeUndefined();
  });
});

describe(`clipboard text on ${server.browser}`, () => {
  it("keeps the clipboard's exact text and maps the formatting onto it", () => {
    const code = richFromClipboard(
      '<div style="white-space: pre;"><div><span>def f():</span></div><div><span>    return 1</span></div></div>',
      "def f():\n    return 1",
    );
    expect(code).toEqual({ text: "def f():\n    return 1", marks: [] });
    const spaced = richFromClipboard("<b>a    b</b> c", "a    b c");
    expect(spaced).toEqual({ text: "a    b c", marks: [{ type: MarkKind.bold, start: 0, end: 6, url: "" }] });
  });

  it("separates table cells with tabs and rows with newlines", () => {
    const table = "<table><tr><td>Milk</td><td>2</td></tr><tr><td>Eggs</td><td>10</td></tr></table>";
    expect(richFromHtml(table).text).toBe("Milk\t2\nEggs\t10");
    expect(richFromClipboard(table, "Milk\t2\nEggs\t10").text).toBe("Milk\t2\nEggs\t10");
  });

  it("treats inline white-space: pre as preformatted when there is no plain text", () => {
    expect(richFromHtml('<span style="white-space:pre-wrap">a    b</span>').text).toBe("a    b");
  });

  it("falls back to plain text without formatting when the visible text differs", () => {
    expect(richFromClipboard("<ul><li><b>one</b></li></ul>", "• one")).toEqual({ text: "• one", marks: [] });
  });
});
