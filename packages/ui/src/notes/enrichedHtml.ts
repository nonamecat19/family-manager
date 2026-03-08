import { MarkKind, isAllowedUrl, normalizeMarks, type InlineMark, type RichText } from "./marks.ts";

const INLINE: Readonly<Record<string, number>> = {
  b: MarkKind.bold,
  strong: MarkKind.bold,
  i: MarkKind.italic,
  em: MarkKind.italic,
  s: MarkKind.strike,
  del: MarkKind.strike,
  strike: MarkKind.strike,
  code: MarkKind.code,
};

const BLOCK = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "codeblock", "div", "pre"]);
const SKIPPED = new Set(["script", "style", "img", "head", "title", "template"]);

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attributes);
  if (!match) return null;
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

export function richFromEnrichedHtml(html: string): RichText {
  let text = "";
  const marks: InlineMark[] = [];
  const open: { tag: string; type: number | null; url: string; start: number }[] = [];
  let lines = 0;
  let blockDepth = 0;
  let skipping: string | null = null;

  const startLine = () => {
    if (lines > 0) text += "\n";
    lines += 1;
  };

  const token = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*?)(\/?)>|([^<]+)|</g;
  for (const match of html.matchAll(token)) {
    const [, closing, rawTag, attributes = "", , content] = match;
    if (content !== undefined || rawTag === undefined) {
      if (skipping) continue;
      const value = decodeEntities((content ?? "<").replace(/[\r\n]/g, "")).replace(/\u00a0/g, " ");
      if (value === "") continue;
      if (blockDepth === 0 && value.trim() === "") continue;
      if (lines === 0) startLine();
      text += value;
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (skipping) {
      if (closing && tag === skipping) skipping = null;
      continue;
    }
    if (SKIPPED.has(tag)) {
      if (!closing && !match[4] && tag !== "img") skipping = tag;
      continue;
    }
    if (tag === "br") {
      if (blockDepth > 0) text += "\n";
      else startLine();
      continue;
    }
    if (BLOCK.has(tag)) {
      if (closing) blockDepth = Math.max(0, blockDepth - 1);
      else {
        if (blockDepth === 0) startLine();
        blockDepth += 1;
      }
      continue;
    }
    const type = tag === "a" ? MarkKind.link : (INLINE[tag] ?? null);
    if (closing) {
      for (let index = open.length - 1; index >= 0; index--) {
        const entry = open[index];
        if (!entry || entry.tag !== tag) continue;
        if (entry.type !== null && text.length > entry.start) {
          marks.push({ type: entry.type, start: entry.start, end: text.length, url: entry.url });
        }
        open.splice(index, 1);
        break;
      }
      continue;
    }
    if (match[4]) continue;
    const url = tag === "a" ? (attribute(attributes, "href") ?? "").trim() : "";
    open.push({ tag, type: tag === "a" && !isAllowedUrl(url) ? null : type, url, start: text.length });
  }
  for (const entry of open) {
    if (entry.type !== null && text.length > entry.start) marks.push({ type: entry.type, start: entry.start, end: text.length, url: entry.url });
  }
  return { text, marks: normalizeMarks(text, marks) };
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeSpaces(text: string, start: number, end: number, from: number, to: number): string {
  let out = "";
  let leading = text.slice(from, start).trim() === "";
  for (let index = start; index < end; index++) {
    const char = text[index] ?? "";
    if (char !== " ") {
      leading = false;
      out += escapeText(char);
      continue;
    }
    out += leading || (index + 1 < to && text[index + 1] === " ") ? "&nbsp;" : " ";
  }
  return out;
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

const ORDER: readonly [number, string][] = [
  [MarkKind.bold, "b"],
  [MarkKind.italic, "i"],
  [MarkKind.strike, "s"],
  [MarkKind.code, "code"],
];

function line(rich: RichText, from: number, to: number): string {
  const cuts = new Set<number>([from, to]);
  for (const mark of rich.marks) {
    if (mark.start > from && mark.start < to) cuts.add(mark.start);
    if (mark.end > from && mark.end < to) cuts.add(mark.end);
  }
  const points = [...cuts].sort((left, right) => left - right);
  let out = "";
  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index] ?? 0;
    const end = points[index + 1] ?? 0;
    const active = rich.marks.filter((mark) => mark.start <= start && end <= mark.end);
    let piece = escapeSpaces(rich.text, start, end, from, to);
    for (const [type, tag] of [...ORDER].reverse()) {
      if (active.some((mark) => mark.type === type)) piece = `<${tag}>${piece}</${tag}>`;
    }
    const link = active.find((mark) => mark.type === MarkKind.link);
    if (link && isAllowedUrl(link.url)) piece = `<a href="${escapeAttribute(link.url)}">${piece}</a>`;
    out += piece;
  }
  return `<p>${out}</p>`;
}

export function richToEnrichedHtml(rich: RichText): string {
  const paragraphs: string[] = [];
  let from = 0;
  for (;;) {
    const at = rich.text.indexOf("\n", from);
    const to = at < 0 ? rich.text.length : at;
    paragraphs.push(line(rich, from, to));
    if (at < 0) break;
    from = at + 1;
  }
  return `<html>\n${paragraphs.join("\n")}\n</html>`;
}
