import { describe, expect, it } from "vitest";

import { decodeEntities, richFromEnrichedHtml, richToEnrichedHtml } from "./enrichedHtml.ts";
import { MarkKind, type InlineMark, type RichText } from "./marks.ts";

const mark = (type: number, start: number, end: number, url = ""): InlineMark => ({ type, start, end, url });

describe("decodeEntities", () => {
  it("decodes the numeric entities the Android serializer writes for Cyrillic and emoji", () => {
    expect(decodeEntities("&#1055;&#1088;&#1080;&#1074;&#1110;&#1090; &#128512;")).toBe("Привіт 😀");
    expect(decodeEntities("&#x41;&amp;&lt;&gt;&quot;&apos;")).toBe("A&<>\"'");
  });

  it("turns a lone surrogate or out-of-range code into a replacement character", () => {
    expect(decodeEntities("&#55357;&#1114112;")).toBe("��");
  });

  it("maps the serializer's &nbsp; padding back to spaces and keeps a real no-break space", () => {
    expect(decodeEntities("a&nbsp; b&#160;c")).toBe("a  b c");
  });
});

describe("richFromEnrichedHtml", () => {
  it("reads the Android output format into text and marks, never keeping HTML", () => {
    const html = '<html>\n<p>&#1046;&#1080;&#1088;&#1085;&#1077; <b>bold</b> <i>it</i> <s>st</s> <code>c</code> <a href="https://a.example/?x=1&amp;y=2">link</a></p>\n</html>';
    expect(richFromEnrichedHtml(html)).toEqual({
      text: "Жирне bold it st c link",
      marks: [
        mark(MarkKind.bold, 6, 10),
        mark(MarkKind.italic, 11, 13),
        mark(MarkKind.strike, 14, 16),
        mark(MarkKind.code, 17, 18),
        mark(MarkKind.link, 19, 23, "https://a.example/?x=1&y=2"),
      ],
    });
  });

  it("joins paragraphs and empty lines with newlines", () => {
    expect(richFromEnrichedHtml("<html>\n<p>a</p>\n<br>\n<p>b</p>\n</html>").text).toBe("a\n\nb");
    expect(richFromEnrichedHtml("<html>\n<p></p>\n</html>").text).toBe("");
  });

  it("drops links with unsafe schemes, unknown tags, scripts and underline but keeps their text", () => {
    const html = '<html><p><a href="javascript:alert(1)">x</a><u>u</u><span style="color:red">s</span><script>alert(1)</script><mention text="m" indicator="@">@m</mention></p></html>';
    expect(richFromEnrichedHtml(html)).toEqual({ text: "xus@m", marks: [] });
  });

  it("handles nested and overlapping inline tags", () => {
    expect(richFromEnrichedHtml("<html><p><b>a<i>b</i></b><i>c</i></p></html>")).toEqual({
      text: "abc",
      marks: [mark(MarkKind.bold, 0, 2), mark(MarkKind.italic, 1, 3)],
    });
  });
});

describe("round trip", () => {
  const cases: RichText[] = [
    { text: "", marks: [] },
    { text: "Привіт, світе! 😀 a  b & <c>", marks: [mark(MarkKind.bold, 0, 6), mark(MarkKind.italic, 3, 13)] },
    { text: "see docs", marks: [mark(MarkKind.link, 4, 8, 'https://a.example/"q"?a=1&b=<2>'), mark(MarkKind.code, 0, 3)] },
    { text: "line one\nline two", marks: [mark(MarkKind.strike, 5, 13)] },
  ];

  it.each(cases)("keeps $text", (rich) => {
    const html = richToEnrichedHtml(rich);
    expect(html).not.toMatch(/<script|on\w+=/i);
    const back = richFromEnrichedHtml(html);
    expect(back.text).toBe(rich.text);
    expect(back.marks).toEqual(
      rich.text.includes("\n")
        ? [mark(MarkKind.strike, 5, 8), mark(MarkKind.strike, 9, 13)]
        : [...rich.marks].sort((left, right) => left.start - right.start || left.end - right.end),
    );
  });

  it("never writes a link the server would refuse", () => {
    expect(richToEnrichedHtml({ text: "x", marks: [mark(MarkKind.link, 0, 1, "javascript:alert(1)")] })).toBe("<html>\n<p>x</p>\n</html>");
  });
});

describe("spaces the Android parser would collapse", () => {
  it("writes runs and leading spaces the way the library serializes them", () => {
    expect(richToEnrichedHtml({ text: "a  b\n  c", marks: [] })).toContain("a&nbsp; b");
    expect(richToEnrichedHtml({ text: "a  b\n  c", marks: [] })).toContain("&nbsp;&nbsp;c");
    expect(richToEnrichedHtml({ text: " x", marks: [mark(MarkKind.bold, 0, 2)] })).toContain("<b>&nbsp;x</b>");
  });

  it("reads non-breaking spaces back as the spaces they stand for", () => {
    const rich: RichText = { text: "  indented  twice ", marks: [mark(MarkKind.italic, 2, 10)] };
    expect(richFromEnrichedHtml(richToEnrichedHtml(rich))).toEqual(rich);
    expect(richFromEnrichedHtml("<html>\n<p>a&#160;&#160;b</p>\n</html>").text).toBe("a  b");
  });
});
