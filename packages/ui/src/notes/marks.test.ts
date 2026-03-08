import { describe, expect, it } from "vitest";

import {
  MarkKind,
  activeKinds,
  applyInlineMarkdown,
  editText,
  insertRich,
  isAllowedUrl,
  joinRich,
  normalizeMarks,
  replaceRange,
  setLink,
  splitRich,
  toggleMark,
  type InlineMark,
  type RichText,
} from "./marks.ts";
import { RichHistory } from "./richHistory.ts";

const bold = (start: number, end: number): InlineMark => ({ type: MarkKind.bold, start, end, url: "" });
const italic = (start: number, end: number): InlineMark => ({ type: MarkKind.italic, start, end, url: "" });
const code = (start: number, end: number): InlineMark => ({ type: MarkKind.code, start, end, url: "" });
const link = (start: number, end: number, url: string): InlineMark => ({ type: MarkKind.link, start, end, url });
const rich = (text: string, ...marks: InlineMark[]): RichText => ({ text, marks });

describe("normalizeMarks", () => {
  it("clips, drops empty and unknown marks, clears urls of non-links and merges overlaps", () => {
    expect(
      normalizeMarks("hello world", [
        bold(-3, 3),
        bold(2, 5),
        { type: 99, start: 0, end: 4, url: "" },
        italic(4, 4),
        { type: MarkKind.italic, start: 6, end: 40, url: "https://x" },
      ]),
    ).toEqual([bold(0, 5), italic(6, 11)]);
  });

  it("drops links outside http, https, mailto and tel", () => {
    expect(
      normalizeMarks("abcdef", [
        link(0, 1, "javascript:alert(1)"),
        link(1, 2, "data:text/html,x"),
        link(2, 3, " https://a"),
        link(3, 4, "HTTPS://ok.example"),
        link(4, 5, "mailto:a@b.c"),
        link(5, 6, "tel:+380441234567"),
      ]),
    ).toEqual([link(3, 4, "HTTPS://ok.example"), link(4, 5, "mailto:a@b.c"), link(5, 6, "tel:+380441234567")]);
  });

  it("never cuts a surrogate pair", () => {
    expect(normalizeMarks("a😀b", [bold(2, 4)])).toEqual([bold(1, 4)]);
    expect(normalizeMarks("a😀b", [bold(0, 2)])).toEqual([bold(0, 3)]);
  });

  it("matches the server's url rule", () => {
    expect(isAllowedUrl("https://приклад.укр/шлях")).toBe(true);
    expect(isAllowedUrl("https://a b")).toBe(false);
    expect(isAllowedUrl("https://a​b")).toBe(false);
    expect(isAllowedUrl(`https://${"a".repeat(2050)}`)).toBe(false);
    expect(isAllowedUrl("vbscript:x")).toBe(false);
  });
});

describe("text edits move marks", () => {
  it("typing inside a mark grows it, typing before it shifts it", () => {
    const start = rich("один два", bold(5, 8));
    expect(replaceRange(start, 6, 6, "ж").marks).toEqual([bold(5, 9)]);
    expect(replaceRange(start, 0, 0, "ще ").marks).toEqual([bold(8, 11)]);
  });

  it("typing at the end of bold continues bold, at the end of a link or code does not", () => {
    expect(replaceRange(rich("ab", bold(0, 2)), 2, 2, "c").marks).toEqual([bold(0, 3)]);
    expect(replaceRange(rich("ab", link(0, 2, "https://a")), 2, 2, "c").marks).toEqual([link(0, 2, "https://a")]);
    expect(replaceRange(rich("ab", code(0, 2)), 2, 2, "c").marks).toEqual([code(0, 2)]);
  });

  it("typing at the start of a mark does not join it", () => {
    expect(replaceRange(rich("ab", bold(0, 2)), 0, 0, "x").marks).toEqual([bold(1, 3)]);
  });

  it("deleting inside, across and around marks", () => {
    const start = rich("0123456789", bold(2, 5), italic(6, 9));
    expect(replaceRange(start, 3, 4, "")).toEqual(rich("012456789", bold(2, 4), italic(5, 8)));
    expect(replaceRange(start, 4, 7, "")).toEqual(rich("0123789", bold(2, 4), italic(4, 6)));
    expect(replaceRange(start, 0, 10, "")).toEqual(rich(""));
  });

  it("replacing a selection keeps the marks of its first character", () => {
    expect(replaceRange(rich("a bold b", bold(2, 6)), 2, 6, "жирне").marks).toEqual([bold(2, 7)]);
    expect(replaceRange(rich("plain bold", bold(6, 10)), 3, 8, "X").marks).toEqual([bold(4, 6)]);
  });

  it("editText uses the selection hint when the diff is ambiguous", () => {
    const start = rich("aa", bold(1, 2));
    expect(editText(start, "aaa", { start: 0, end: 0 }).marks).toEqual([bold(2, 3)]);
    expect(editText(start, "aaa").marks).toEqual([bold(1, 3)]);
  });

  it("editText survives a hint that does not match", () => {
    expect(editText(rich("abc", bold(0, 3)), "abXc", { start: 0, end: 0 })).toEqual(rich("abXc", bold(0, 4)));
  });

  it("insertRich places pasted marks at the caret", () => {
    expect(insertRich(rich("ab", italic(0, 2)), { start: 1, end: 1 }, rich("XY", bold(0, 2)))).toEqual(
      rich("aXYb", italic(0, 4), bold(1, 3)),
    );
  });
});

describe("split and join", () => {
  it("split keeps marks on both sides of the cut", () => {
    const [head, tail] = splitRich(rich("Привіт світ", bold(4, 9), link(7, 11, "https://a")), 6);
    expect(head).toEqual(rich("Привіт", bold(4, 6)));
    expect(tail).toEqual(rich(" світ", bold(0, 3), link(1, 5, "https://a")));
  });

  it("join is the inverse of split", () => {
    const whole = rich("Привіт світ", bold(4, 9), link(7, 11, "https://a"));
    for (let at = 0; at <= whole.text.length; at++) {
      const [head, tail] = splitRich(whole, at);
      expect(joinRich(head, tail)).toEqual(whole);
    }
  });

  it("joining a block without marks keeps the other block's marks", () => {
    expect(joinRich(rich("ab", bold(0, 2)), rich("cd"))).toEqual(rich("abcd", bold(0, 2)));
    expect(joinRich(rich("ab"), rich("cd", italic(0, 1)))).toEqual(rich("abcd", italic(2, 3)));
  });
});

describe("toggling and links", () => {
  it("toggles bold on and off for a range", () => {
    const on = toggleMark(rich("hello world"), { start: 0, end: 5 }, MarkKind.bold);
    expect(on.marks).toEqual([bold(0, 5)]);
    expect(toggleMark(on, { start: 1, end: 3 }, MarkKind.bold).marks).toEqual([bold(0, 1), bold(3, 5)]);
    expect(toggleMark(on, { start: 3, end: 8 }, MarkKind.bold).marks).toEqual([bold(0, 8)]);
  });

  it("reports active formatting for a selection", () => {
    const text = rich("hello", bold(0, 5), italic(0, 2));
    expect([...activeKinds(text, { start: 0, end: 5 })]).toEqual([MarkKind.bold]);
    expect([...activeKinds(text, { start: 0, end: 2 })].sort()).toEqual([MarkKind.bold, MarkKind.italic]);
  });

  it("sets, replaces and removes a link, refusing unsafe schemes", () => {
    const linked = setLink(rich("see docs"), { start: 4, end: 8 }, " https://a.example ");
    expect(linked.marks).toEqual([link(4, 8, "https://a.example")]);
    expect(setLink(linked, { start: 4, end: 8 }, "javascript:alert(1)")).toBe(linked);
    expect(setLink(linked, { start: 4, end: 8 }, "").marks).toEqual([]);
  });
});

describe("Markdown typing", () => {
  const typed = (text: string) => applyInlineMarkdown(rich(text), text.length);

  it("turns **x**, __x__, *x*, _x_, ~~x~~ and `x` into marks", () => {
    expect(typed("a **жирне**")).toEqual({ rich: rich("a жирне", bold(2, 7)), caret: 7, type: MarkKind.bold });
    expect(typed("__b__")).toEqual({ rich: rich("b", bold(0, 1)), caret: 1, type: MarkKind.bold });
    expect(typed("a *нахил*")).toEqual({ rich: rich("a нахил", italic(2, 7)), caret: 7, type: MarkKind.italic });
    expect(typed("_i_")).toEqual({ rich: rich("i", italic(0, 1)), caret: 1, type: MarkKind.italic });
    expect(typed("~~s~~")?.rich.marks).toEqual([{ type: MarkKind.strike, start: 0, end: 1, url: "" }]);
    expect(typed("`c`")?.rich).toEqual(rich("c", code(0, 1)));
  });

  it("turns [text](url) into a link only for allowed schemes", () => {
    expect(typed("see [сайт](https://a.example)")).toEqual({
      rich: rich("see сайт", link(4, 8, "https://a.example")),
      caret: 8,
      type: MarkKind.link,
    });
    expect(typed("[x](javascript:alert(1))")).toBeNull();
  });

  it("leaves snake_case, lone stars and padded fences alone", () => {
    expect(typed("snake_case_word")).toBeNull();
    expect(typed("2 * 3 *")).toBeNull();
    expect(typed("** a**")).toBeNull();
    expect(typed("**bold*")).toBeNull();
  });

  it("keeps marks after the shortcut in place", () => {
    const start = rich("**a** tail", italic(6, 10));
    expect(applyInlineMarkdown(start, 5)).toEqual({ rich: rich("a tail", bold(0, 1), italic(2, 6)), caret: 1, type: MarkKind.bold });
  });

  it("does nothing inside code", () => {
    expect(applyInlineMarkdown(rich("**a**", code(0, 5)), 5)).toBeNull();
  });
});

describe("RichHistory", () => {
  it("groups typing within a word and undoes and redoes whole groups", () => {
    let now = 0;
    const history = new RichHistory(() => now);
    const entry = (text: string) => ({ rich: rich(text), selection: { start: text.length, end: text.length } });
    history.record(entry(""), "type", "a");
    now += 100;
    history.record(entry("a"), "type", "b");
    now += 100;
    history.record(entry("ab"), "type", " ");
    now += 100;
    history.record(entry("ab "), "type", "c");
    expect(history.undo(entry("ab c"))?.rich.text).toBe("ab ");
    expect(history.undo(entry("ab "))?.rich.text).toBe("ab");
    expect(history.undo(entry("ab"))?.rich.text).toBe("");
    expect(history.undo(entry(""))).toBeNull();
    expect(history.redo(entry(""))?.rich.text).toBe("ab");
  });

  it("keeps formatting changes as their own steps and restores marks", () => {
    const history = new RichHistory(() => 0);
    const plain = { rich: rich("ab"), selection: { start: 0, end: 2 } };
    history.record(plain, "format");
    const undone = history.undo({ rich: rich("ab", bold(0, 2)), selection: { start: 0, end: 2 } });
    expect(undone).toEqual(plain);
  });
});

describe("the 500-mark cap", () => {
  const full = (): RichText => ({
    text: "ab".repeat(500),
    marks: Array.from({ length: 500 }, (_, index) => ({ type: MarkKind.bold, start: 2 * index, end: 2 * index + 1, url: "" })),
  });

  it("refuses a formatting change that would evict an existing mark", () => {
    const rich = full();
    expect(toggleMark(rich, { start: 1, end: 2 }, MarkKind.italic)).toBe(rich);
    expect(setLink(rich, { start: 1, end: 2 }, "https://example.com")).toBe(rich);
  });

  it("still allows changes that remove marks", () => {
    const rich = full();
    expect(toggleMark(rich, { start: 0, end: 1 }, MarkKind.bold).marks).toHaveLength(499);
  });

  it("pastes past the cap as plain text and keeps every existing mark", () => {
    const rich = full();
    const next = insertRich(rich, { start: 1000, end: 1000 }, { text: "xy", marks: [{ type: MarkKind.italic, start: 0, end: 2, url: "" }] });
    expect(next.text).toBe(`${rich.text}xy`);
    expect(next.marks).toEqual(rich.marks);
  });

  it("leaves Markdown typing as text when it would exceed the cap", () => {
    const rich = { text: `${"ab".repeat(500)}**x**`, marks: full().marks };
    expect(applyInlineMarkdown(rich, rich.text.length)).toBeNull();
    const linked = { text: `${"ab".repeat(500)}[x](https://example.com)`, marks: full().marks };
    expect(applyInlineMarkdown(linked, linked.text.length)).toBeNull();
  });

  it("joining keeps every mark so the caller can refuse a join over the cap", () => {
    const half = (type: MarkKind): RichText => ({
      text: "ab".repeat(300),
      marks: Array.from({ length: 300 }, (_, index) => ({ type, start: 2 * index, end: 2 * index + 1, url: "" })),
    });
    expect(joinRich(half(MarkKind.bold), half(MarkKind.italic)).marks).toHaveLength(600);
  });

  it("treats a non-string URL as not allowed instead of throwing", () => {
    expect(isAllowedUrl(undefined as unknown as string)).toBe(false);
  });
});
