export interface LayoutProblem {
  text: string;
  message: string;
}

const CLIPPING = new Set(["hidden", "clip"]);
const SCROLLING = new Set(["auto", "scroll"]);
const SLACK = 1;
const MIN_INSET = 6;

function ownText(element: Element): string {
  let text = "";
  for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
  return text.trim();
}

function clips(element: Element): boolean {
  const style = getComputedStyle(element);
  return CLIPPING.has(style.overflowX) || CLIPPING.has(style.overflowY);
}

function scrollsSideways(element: Element, frame: Element): boolean {
  for (let node = element.parentElement; node && node !== frame; node = node.parentElement) {
    if (SCROLLING.has(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

function outside(inner: DOMRect, outer: DOMRect): boolean {
  return (
    inner.left < outer.left - SLACK ||
    inner.right > outer.right + SLACK ||
    inner.top < outer.top - SLACK ||
    inner.bottom > outer.bottom + SLACK
  );
}

function contentEdges(element: Element): { left: number; right: number } {
  const rect = element.getBoundingClientRect();
  const scale = scaleOf(element);
  const style = getComputedStyle(element);
  const inset = (...values: string[]) => values.reduce((sum, value) => sum + (Number.parseFloat(value) || 0), 0) * scale;
  return {
    left: rect.left + inset(style.borderLeftWidth, style.paddingLeft),
    right: rect.right - inset(style.borderRightWidth, style.paddingRight),
  };
}

function scaleOf(element: Element): number {
  const width = element instanceof HTMLElement ? element.offsetWidth : 0;
  return width > 0 ? element.getBoundingClientRect().width / width : 1;
}

function painted(element: Element): boolean {
  const style = getComputedStyle(element);
  const filled = style.backgroundColor !== "transparent" && style.backgroundColor !== "rgba(0, 0, 0, 0)";
  const bordered = [style.borderLeftWidth, style.borderRightWidth].some((width) => Number.parseFloat(width) > 0);
  return filled || bordered;
}

function paintedBox(element: Element, frame: Element): Element | null {
  for (let node = element.parentElement; node && node !== frame; node = node.parentElement) {
    if (painted(node)) return node;
  }
  return null;
}

let measure: CanvasRenderingContext2D | null = null;

export type WordBreaks = "any" | "amounts";

function widestWord(element: Element, text: string, words: (word: string) => boolean): { word: string; width: number } {
  measure ??= document.createElement("canvas").getContext("2d");
  const style = getComputedStyle(element);
  if (!measure) return { word: "", width: 0 };
  measure.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const spacing = Number.parseFloat(style.letterSpacing) || 0;
  let widest = { word: "", width: 0 };
  for (const raw of text.split(/[\s\-‐–]+/)) {
    if (!words(raw)) continue;
    const word = style.textTransform === "uppercase" ? raw.toUpperCase() : raw;
    const width = measure.measureText(word).width + spacing * Math.max(word.length - 1, 0);
    if (width > widest.width) widest = { word: raw, width };
  }
  return widest;
}

function lineCount(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  const tops = new Set<number>();
  for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top));
  range.detach();
  return tops.size;
}

function overlaps(a: DOMRect, b: DOMRect): boolean {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > SLACK && height > SLACK;
}

function name(element: Element): string {
  let text = ownText(element) || element.getAttribute("aria-label") || "";
  for (let node = element.parentElement; !text && node; node = node.parentElement) {
    text = node.getAttribute("aria-label") || node.textContent?.trim() || "";
  }
  text ||= element.tagName.toLowerCase();
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

function scrolledAway(element: Element, rect: DOMRect, frame: Element): boolean {
  if (!insideScroller(element, frame)) return false;
  for (let node = element.parentElement; node && node !== frame.parentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    const hides = [style.overflowX, style.overflowY].some((value) => CLIPPING.has(value) || SCROLLING.has(value));
    if (hides && outside(rect, node.getBoundingClientRect())) return true;
  }
  return false;
}

export interface LayoutOptions {
  ellipsis?: boolean;
  scrolled?: boolean;
  initials?: boolean;
  wrapped?: boolean;
}

function insideScroller(element: Element, frame: Element): boolean {
  for (let node = element.parentElement; node && node !== frame.parentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (SCROLLING.has(style.overflowX) || SCROLLING.has(style.overflowY)) return true;
  }
  return false;
}

function ellipsized(element: Element): boolean {
  const style = getComputedStyle(element);
  const clamp = style.getPropertyValue("-webkit-line-clamp");
  return style.textOverflow === "ellipsis" || (clamp !== "" && clamp !== "none");
}

export function layoutProblems(frame: Element, wordBreaks: WordBreaks = "any", options: LayoutOptions = {}): LayoutProblem[] {
  const counted = wordBreaks === "any" ? () => true : (word: string) => /\d/.test(word);
  const problems: LayoutProblem[] = [];
  const bounds = frame.getBoundingClientRect();
  const texts: { element: Element; rect: DOMRect; text: string }[] = [];
  for (const element of frame.querySelectorAll("*")) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (options.scrolled && scrolledAway(element, rect, frame)) continue;
    const text = name(element);
    if (!scrollsSideways(element, frame) && (rect.left < bounds.left - SLACK || rect.right > bounds.right + SLACK)) {
      const by = Math.round(Math.max(bounds.left - rect.left, rect.right - bounds.right));
      problems.push({ text, message: `"${text}" sticks out of the ${Math.round(bounds.width)} px frame by ${by} px` });
    }
    if (!ownText(element) || element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) continue;
    texts.push({ element, rect, text });
    if (element instanceof HTMLElement && element.clientWidth > 0) {
      const widest = widestWord(element, ownText(element), counted);
      if (widest.width > element.clientWidth + SLACK && (!options.wrapped || lineCount(element) > 1)) {
        problems.push({ text, message: `"${text}" breaks the word "${widest.word}" across lines` });
      }
    }
    const parent = element.parentElement;
    if (parent && parent !== frame.parentElement && !scrollsSideways(element, frame)) {
      const edges = contentEdges(parent);
      if (rect.left < edges.left - SLACK || rect.right > edges.right + SLACK) {
        problems.push({ text, message: `"${text}" runs past the padding of its container` });
      }
    }
    const box = paintedBox(element, frame);
    if (box && !(options.initials && [...ownText(element)].length <= 2)) {
      const edge = box.getBoundingClientRect();
      const inset = MIN_INSET * scaleOf(box);
      if (rect.left < edge.left + inset - SLACK || rect.right > edge.right - inset + SLACK) {
        problems.push({ text, message: `"${text}" comes closer than ${MIN_INSET} px to the edge of its box` });
      }
    }
    if (options.ellipsis && ellipsized(element)) continue;
    if (clips(element) && (element.scrollWidth > element.clientWidth + SLACK || element.scrollHeight > element.clientHeight + SLACK)) {
      problems.push({ text, message: `"${text}" is truncated` });
      continue;
    }
    if (options.scrolled && insideScroller(element, frame)) continue;
    for (let parent = element.parentElement; parent && parent !== frame.parentElement; parent = parent.parentElement) {
      if (clips(parent) && outside(rect, parent.getBoundingClientRect())) {
        problems.push({ text, message: `"${text}" is cut off by its container` });
        break;
      }
    }
  }
  texts.forEach((a, index) => {
    for (const b of texts.slice(index + 1)) {
      if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
      if (overlaps(a.rect, b.rect)) problems.push({ text: a.text, message: `"${a.text}" overlaps "${b.text}"` });
    }
  });
  return problems;
}
