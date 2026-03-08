import { MarkKind, isAllowedUrl, type InlineMark, type RichText, type Selection } from "./marks.ts";

const WRAPPERS: readonly [number, string][] = [
  [MarkKind.bold, "strong"],
  [MarkKind.italic, "em"],
  [MarkKind.strike, "s"],
  [MarkKind.code, "code"],
];

function segments(rich: RichText): { start: number; end: number; marks: InlineMark[] }[] {
  const cuts = new Set<number>([0, rich.text.length]);
  for (const mark of rich.marks) {
    cuts.add(mark.start);
    cuts.add(mark.end);
  }
  const points = [...cuts].filter((point) => point >= 0 && point <= rich.text.length).sort((left, right) => left - right);
  const out: { start: number; end: number; marks: InlineMark[] }[] = [];
  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index] ?? 0;
    const end = points[index + 1] ?? 0;
    if (start === end) continue;
    out.push({ start, end, marks: rich.marks.filter((mark) => mark.start <= start && end <= mark.end) });
  }
  return out;
}

export function renderRich(root: HTMLElement, rich: RichText): void {
  const document = root.ownerDocument;
  const nodes: Node[] = [];
  for (const segment of segments(rich)) {
    let node: Node = document.createTextNode(rich.text.slice(segment.start, segment.end));
    for (const [type, tag] of [...WRAPPERS].reverse()) {
      if (!segment.marks.some((mark) => mark.type === type)) continue;
      const wrapper = document.createElement(tag);
      wrapper.appendChild(node);
      node = wrapper;
    }
    const link = segment.marks.find((mark) => mark.type === MarkKind.link);
    if (link && isAllowedUrl(link.url)) {
      const anchor = document.createElement("a");
      anchor.setAttribute("href", link.url);
      anchor.setAttribute("rel", "noopener noreferrer nofollow");
      anchor.setAttribute("target", "_blank");
      anchor.style.color = "var(--rich-link, inherit)";
      anchor.style.textDecorationLine = "underline";
      anchor.appendChild(node);
      node = anchor;
    }
    nodes.push(node);
  }
  if (rich.text.endsWith("\n") || rich.text === "") nodes.push(document.createElement("br"));
  root.replaceChildren(...nodes);
}

export function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  if (!root.contains(node)) return node.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING ? 0 : textOf(root).length;
  const range = root.ownerDocument.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

export function textOf(root: HTMLElement): string {
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  return range.toString();
}

export function readSelection(root: HTMLElement): Selection | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  return {
    start: offsetOf(root, range.startContainer, range.startOffset),
    end: offsetOf(root, range.endContainer, range.endOffset),
  };
}

export function rangeOffsets(root: HTMLElement, range: StaticRange | Range): Selection | null {
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  return {
    start: offsetOf(root, range.startContainer, range.startOffset),
    end: offsetOf(root, range.endContainer, range.endOffset),
  };
}

function pointAt(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const length = text.data.length;
    if (remaining <= length) return { node: text, offset: remaining };
    remaining -= length;
    last = text;
  }
  if (last) return { node: last, offset: last.data.length };
  return { node: root, offset: 0 };
}

export function writeSelection(root: HTMLElement, selection: Selection): void {
  const document = root.ownerDocument;
  const native = document.getSelection();
  if (!native) return;
  const start = pointAt(root, selection.start);
  const end = selection.end === selection.start ? start : pointAt(root, selection.end);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  native.removeAllRanges();
  native.addRange(range);
}
