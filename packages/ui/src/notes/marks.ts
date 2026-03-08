export const MarkKind = {
  bold: 1,
  italic: 2,
  strike: 3,
  code: 4,
  link: 5,
} as const;

export type MarkKind = (typeof MarkKind)[keyof typeof MarkKind];

export interface InlineMark {
  type: number;
  start: number;
  end: number;
  url: string;
}

export interface RichText {
  text: string;
  marks: InlineMark[];
}

export interface Selection {
  start: number;
  end: number;
}

export const MAX_MARKS = 500;
export const MAX_URL_LENGTH = 2048;

const ALLOWED_URL = /^(?:https?|mailto|tel):[^\s\p{Cc}\p{Cf}]+$/iu;
const KINDS: ReadonlySet<number> = new Set(Object.values(MarkKind));

export function isAllowedUrl(url: string): boolean {
  return typeof url === "string" && url.length <= MAX_URL_LENGTH && ALLOWED_URL.test(url);
}

function insidePair(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return false;
  const high = text.charCodeAt(offset - 1);
  const low = text.charCodeAt(offset);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

function compare(left: InlineMark, right: InlineMark): number {
  return left.start - right.start || left.end - right.end || left.type - right.type || (left.url < right.url ? -1 : left.url > right.url ? 1 : 0);
}

export function normalizeMarks(text: string, marks: readonly InlineMark[]): InlineMark[] {
  const clipped: InlineMark[] = [];
  for (const mark of marks) {
    if (!KINDS.has(mark.type)) continue;
    let start = clamp(Math.trunc(mark.start), 0, text.length);
    let end = clamp(Math.trunc(mark.end), 0, text.length);
    if (insidePair(text, start)) start -= 1;
    if (insidePair(text, end)) end += 1;
    if (start >= end) continue;
    const url = mark.type === MarkKind.link ? mark.url : "";
    if (mark.type === MarkKind.link && !isAllowedUrl(url)) continue;
    clipped.push({ type: mark.type, start, end, url });
  }
  clipped.sort((left, right) => left.type - right.type || (left.url < right.url ? -1 : left.url > right.url ? 1 : 0) || left.start - right.start);
  const merged: InlineMark[] = [];
  for (const mark of clipped) {
    const last = merged[merged.length - 1];
    if (last && last.type === mark.type && last.url === mark.url && mark.start <= last.end) {
      last.end = Math.max(last.end, mark.end);
      continue;
    }
    merged.push({ ...mark });
  }
  return merged.sort(compare);
}

export function fitsMarks(rich: RichText): boolean {
  return rich.marks.length <= MAX_MARKS;
}

function within(before: RichText, after: RichText): RichText {
  return fitsMarks(after) || after.marks.length <= before.marks.length ? after : before;
}

export function sameMarks(left: readonly InlineMark[], right: readonly InlineMark[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((mark, index) => {
    const other = right[index];
    return other !== undefined && mark.type === other.type && mark.start === other.start && mark.end === other.end && mark.url === other.url;
  });
}

function extendsAtEnd(type: number): boolean {
  return type !== MarkKind.link && type !== MarkKind.code;
}

export function replaceRange(rich: RichText, start: number, end: number, inserted: string): RichText {
  const from = clamp(start, 0, rich.text.length);
  const to = clamp(end, from, rich.text.length);
  const added = inserted.length;
  const delta = added - (to - from);
  const text = rich.text.slice(0, from) + inserted + rich.text.slice(to);
  const mapStart = (position: number): number => {
    if (position < from) return position;
    if (from === to) return position + added;
    if (position >= to) return position + delta;
    return position === from ? from : from + added;
  };
  const mapEnd = (position: number, mark: InlineMark): number => {
    if (from === to) {
      if (position < from) return position;
      if (position > from) return position + added;
      return extendsAtEnd(mark.type) && mark.start < from ? position + added : position;
    }
    if (position <= from) return position;
    if (position >= to) return position + delta;
    return from + added;
  };
  const marks = rich.marks.map((mark) => ({ ...mark, start: mapStart(mark.start), end: mapEnd(mark.end, mark) }));
  return { text, marks: normalizeMarks(text, marks) };
}

export function insertRich(rich: RichText, selection: Selection, piece: RichText): RichText {
  const start = clamp(Math.min(selection.start, selection.end), 0, rich.text.length);
  const end = clamp(Math.max(selection.start, selection.end), start, rich.text.length);
  const replaced = replaceRange(rich, start, end, piece.text);
  const shifted = piece.marks.map((mark) => ({ ...mark, start: mark.start + start, end: mark.end + start }));
  const formatted = { text: replaced.text, marks: normalizeMarks(replaced.text, [...replaced.marks, ...shifted]) };
  return fitsMarks(formatted) ? formatted : replaced;
}

export function diffRange(before: string, after: string, hint?: Selection): { start: number; end: number; inserted: string } {
  if (hint) {
    const start = clamp(Math.min(hint.start, hint.end), 0, before.length);
    const end = clamp(Math.max(hint.start, hint.end), start, before.length);
    const tail = before.length - end;
    const insertedLength = after.length - start - tail;
    if (
      insertedLength >= 0 &&
      before.slice(0, start) === after.slice(0, start) &&
      before.slice(end) === after.slice(after.length - tail)
    ) {
      return { start, end, inserted: after.slice(start, start + insertedLength) };
    }
  }
  let prefix = 0;
  const shortest = Math.min(before.length, after.length);
  while (prefix < shortest && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix += 1;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  if (insidePair(before, prefix) || insidePair(after, prefix)) prefix -= 1;
  return { start: prefix, end: before.length - suffix, inserted: after.slice(prefix, after.length - suffix) };
}

export function editText(rich: RichText, next: string, hint?: Selection): RichText {
  if (next === rich.text) return rich;
  const change = diffRange(rich.text, next, hint);
  return replaceRange(rich, change.start, change.end, change.inserted);
}

export function covers(marks: readonly InlineMark[], type: number, start: number, end: number): boolean {
  if (start === end) {
    return marks.some((mark) => mark.type === type && mark.start < start && start <= mark.end);
  }
  let cursor = start;
  const sorted = marks.filter((mark) => mark.type === type).sort((left, right) => left.start - right.start);
  for (const mark of sorted) {
    if (mark.start > cursor) break;
    if (mark.end > cursor) cursor = mark.end;
    if (cursor >= end) return true;
  }
  return false;
}

export function activeKinds(rich: RichText, selection: Selection): Set<number> {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  const active = new Set<number>();
  for (const type of KINDS) if (covers(rich.marks, type, start, end)) active.add(type);
  return active;
}

export function linkAt(rich: RichText, selection: Selection): InlineMark | null {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  return (
    rich.marks.find(
      (mark) => mark.type === MarkKind.link && mark.start <= start && (start === end ? start <= mark.end : end <= mark.end),
    ) ?? null
  );
}

function without(marks: readonly InlineMark[], type: number, start: number, end: number): InlineMark[] {
  const out: InlineMark[] = [];
  for (const mark of marks) {
    if (mark.type !== type || mark.end <= start || mark.start >= end) {
      out.push(mark);
      continue;
    }
    if (mark.start < start) out.push({ ...mark, end: start });
    if (mark.end > end) out.push({ ...mark, start: end });
  }
  return out;
}

export function toggleMark(rich: RichText, selection: Selection, type: Exclude<MarkKind, typeof MarkKind.link>): RichText {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  if (start === end) return rich;
  const marks = covers(rich.marks, type, start, end)
    ? without(rich.marks, type, start, end)
    : [...rich.marks, { type, start, end, url: "" }];
  return within(rich, { text: rich.text, marks: normalizeMarks(rich.text, marks) });
}

export function setLink(rich: RichText, selection: Selection, url: string): RichText {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  if (start === end) return rich;
  const cleared = without(rich.marks, MarkKind.link, start, end);
  const trimmed = url.trim();
  if (trimmed === "") return within(rich, { text: rich.text, marks: normalizeMarks(rich.text, cleared) });
  if (!isAllowedUrl(trimmed)) return rich;
  return within(rich, { text: rich.text, marks: normalizeMarks(rich.text, [...cleared, { type: MarkKind.link, start, end, url: trimmed }]) });
}

export function removeMark(rich: RichText, selection: Selection, type: number): RichText {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  if (start === end) return rich;
  return within(rich, { text: rich.text, marks: normalizeMarks(rich.text, without(rich.marks, type, start, end)) });
}

export function removeLink(rich: RichText, selection: Selection): RichText {
  const link = linkAt(rich, selection);
  if (!link) return rich;
  return { text: rich.text, marks: normalizeMarks(rich.text, rich.marks.filter((mark) => mark !== link)) };
}

export function splitRich(rich: RichText, offset: number): [RichText, RichText] {
  const at = clamp(offset, 0, rich.text.length);
  const head = rich.text.slice(0, at);
  const tail = rich.text.slice(at);
  const headMarks: InlineMark[] = [];
  const tailMarks: InlineMark[] = [];
  for (const mark of rich.marks) {
    if (mark.start < at) headMarks.push({ ...mark, end: Math.min(mark.end, at) });
    if (mark.end > at) tailMarks.push({ ...mark, start: Math.max(mark.start, at) - at, end: mark.end - at });
  }
  return [
    { text: head, marks: normalizeMarks(head, headMarks) },
    { text: tail, marks: normalizeMarks(tail, tailMarks) },
  ];
}

export function joinRich(first: RichText, second: RichText): RichText {
  const shift = first.text.length;
  const text = first.text + second.text;
  return {
    text,
    marks: normalizeMarks(text, [
      ...first.marks,
      ...second.marks.map((mark) => ({ ...mark, start: mark.start + shift, end: mark.end + shift })),
    ]),
  };
}

interface InlineRule {
  pattern: RegExp;
  type: MarkKind;
  fence: number;
}

const INLINE_RULES: readonly InlineRule[] = [
  { pattern: /\*\*([^*\s](?:[^*\n]*[^*\s])?)\*\*$/u, type: MarkKind.bold, fence: 2 },
  { pattern: /(?:^|[^_\p{L}\p{N}])__([^_\s](?:[^_\n]*[^_\s])?)__$/u, type: MarkKind.bold, fence: 2 },
  { pattern: /~~([^~\s](?:[^~\n]*[^~\s])?)~~$/u, type: MarkKind.strike, fence: 2 },
  { pattern: /`([^`\n]+)`$/u, type: MarkKind.code, fence: 1 },
  { pattern: /(?:^|[^*\p{L}\p{N}])\*([^*\s](?:[^*\n]*[^*\s])?)\*$/u, type: MarkKind.italic, fence: 1 },
  { pattern: /(?:^|[^_\p{L}\p{N}])_([^_\s](?:[^_\n]*[^_\s])?)_$/u, type: MarkKind.italic, fence: 1 },
];

const LINK_RULE = /\[([^\]\n]+)\]\(([^()\s]+)\)$/u;

export function applyInlineMarkdown(rich: RichText, caret: number): { rich: RichText; caret: number; type: MarkKind } | null {
  const before = rich.text.slice(0, caret);
  const link = LINK_RULE.exec(before);
  if (link && link[1] !== undefined && link[2] !== undefined && isAllowedUrl(link[2])) {
    const open = link.index;
    const label = link[1];
    let next = replaceRange(rich, open + 1 + label.length, caret, "");
    next = replaceRange(next, open, open + 1, "");
    const linked = setLink(next, { start: open, end: open + label.length }, link[2]);
    if (linked === next) return null;
    return { rich: linked, caret: open + label.length, type: MarkKind.link };
  }
  for (const rule of INLINE_RULES) {
    const match = rule.pattern.exec(before);
    if (!match || match[1] === undefined) continue;
    const inner = match[1];
    const fence = rule.fence;
    const closeStart = caret - fence;
    const openStart = closeStart - inner.length - fence;
    if (openStart < 0 || covers(rich.marks, MarkKind.code, openStart, caret)) continue;
    let next = replaceRange(rich, closeStart, caret, "");
    next = replaceRange(next, openStart, openStart + fence, "");
    const markEnd = openStart + inner.length;
    next = { text: next.text, marks: normalizeMarks(next.text, [...without(next.marks, rule.type, openStart, markEnd), { type: rule.type, start: openStart, end: markEnd, url: "" }]) };
    if (!fitsMarks(next)) return null;
    return { rich: next, caret: markEnd, type: rule.type };
  }
  return null;
}
