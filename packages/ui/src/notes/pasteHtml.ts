import { MarkKind, isAllowedUrl, normalizeMarks, type InlineMark, type RichText } from "./marks.ts";

const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "TEMPLATE",
  "NOSCRIPT",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "SVG",
  "MATH",
  "HEAD",
  "TITLE",
  "META",
  "LINK",
  "TEXTAREA",
  "SELECT",
  "INPUT",
  "BUTTON",
  "CANVAS",
  "AUDIO",
  "VIDEO",
  "IMG",
]);

const BLOCKS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TR",
  "UL",
]);

const KEPT: Readonly<Record<string, number>> = {
  B: MarkKind.bold,
  STRONG: MarkKind.bold,
  I: MarkKind.italic,
  EM: MarkKind.italic,
  S: MarkKind.strike,
  CODE: MarkKind.code,
};

function markOf(element: Element): { type: number; url: string } | null {
  const tag = element.tagName.toUpperCase();
  if (tag === "A") {
    const href = (element.getAttribute("href") ?? "").trim();
    return isAllowedUrl(href) ? { type: MarkKind.link, url: href } : null;
  }
  const type = KEPT[tag];
  if (type === undefined) return null;
  if (type === MarkKind.bold) {
    const weight = (element.getAttribute("style") ?? "").match(/font-weight\s*:\s*([a-z0-9]+)/i)?.[1]?.toLowerCase();
    if (weight === "normal" || weight === "400" || weight === "lighter") return null;
  }
  return { type, url: "" };
}

export function richFromHtml(html: string, parser: DOMParser = new DOMParser()): RichText {
  const document = parser.parseFromString(html, "text/html");
  let text = "";
  const marks: InlineMark[] = [];
  let pendingBreak = false;

  const breakLine = () => {
    if (text !== "") pendingBreak = true;
  };
  const append = (value: string) => {
    if (value === "") return;
    if (pendingBreak) {
      text += "\n";
      pendingBreak = false;
    }
    text += value;
  };

  const walk = (node: Node, preformatted: boolean) => {
    if (node.nodeType === 3) {
      const raw = node.nodeValue ?? "";
      append(preformatted ? raw.replace(/\r\n?/g, "\n") : raw.replace(/[\t\n\r\f ]+/g, " "));
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as Element;
    const tag = element.tagName.toUpperCase();
    if (SKIPPED.has(tag)) return;
    if (tag === "BR") {
      if (text === "") return;
      if (pendingBreak) text += "\n";
      pendingBreak = true;
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) breakLine();
    const cell = tag === "TD" || tag === "TH";
    if (cell && element.previousElementSibling && !pendingBreak && text !== "") text += "\t";
    const mark = markOf(element);
    const start = text.length + (pendingBreak ? 1 : 0);
    const pre = preformatted || tag === "PRE" || /white-space\s*:\s*(?:pre|pre-wrap|break-spaces)\b/i.test(element.getAttribute("style") ?? "");
    for (const child of Array.from(element.childNodes)) walk(child, pre);
    if (mark && text.length > start) marks.push({ type: mark.type, start, end: text.length, url: mark.url });
    if (block) breakLine();
  };

  const body = document.body;
  if (body) for (const child of Array.from(body.childNodes)) walk(child, false);
  return { text, marks: normalizeMarks(text, marks) };
}

export function richFromPlain(plain: string): RichText {
  return { text: plain.replace(/\r\n?/g, "\n"), marks: [] };
}

const SPACE = /\s/u;

function visible(text: string): number[] {
  const positions: number[] = [];
  for (let index = 0; index < text.length; index += 1) if (!SPACE.test(text[index] ?? "")) positions.push(index);
  return positions;
}

export function richFromClipboard(html: string, plain: string, parser?: DOMParser): RichText {
  const exact = richFromPlain(plain);
  if (html === "") return exact;
  const formatted = richFromHtml(html, parser);
  if (exact.text === "") return formatted;
  if (formatted.text === exact.text) return formatted;
  const from = visible(formatted.text);
  const to = visible(exact.text);
  if (from.length !== to.length || from.some((at, index) => formatted.text[at] !== exact.text[to[index] ?? -1])) return exact;
  const rank = (offset: number) => {
    let low = 0;
    let high = from.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((from[middle] ?? 0) < offset) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const marks = formatted.marks.flatMap((mark) => {
    const first = rank(mark.start);
    const last = rank(mark.end) - 1;
    if (last < first) return [];
    return [{ ...mark, start: to[first] ?? 0, end: (to[last] ?? 0) + 1 }];
  });
  return { text: exact.text, marks: normalizeMarks(exact.text, marks) };
}
