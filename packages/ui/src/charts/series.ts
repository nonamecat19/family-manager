import type { Theme } from "@fm/theme";

import type { UiTranslate } from "../labels.tsx";

export type MarkShape = "circle" | "square" | "triangle" | "diamond" | "ring" | "bar" | "cross" | "hexagon";

export const MARK_SHAPES: readonly MarkShape[] = ["circle", "square", "triangle", "diamond", "ring", "bar", "cross", "hexagon"];

function wrap(index: number, length: number): number {
  return ((index % length) + length) % length;
}

export function seriesColor(t: Theme, index: number, own?: string): string {
  if (own && own.trim() !== "") return own;
  return t.series[wrap(index, t.series.length)] ?? t.accent.DEFAULT;
}

export function markShape(index: number): MarkShape {
  return MARK_SHAPES[wrap(index, MARK_SHAPES.length)]!;
}

export function shareOf(value: number, total: number): number {
  return total > 0 ? Math.max(value, 0) / total : 0;
}

export function percentText(tr: UiTranslate, share: number): string {
  return tr("ui.percent", { value: Math.round(share * 100) });
}

export function joinParts(parts: readonly string[]): string {
  return parts.filter((part) => part !== "").join(", ");
}

export interface PointerHost {
  getBoundingClientRect?: () => { left: number; top: number; width: number };
}

export interface PointerEventLike {
  nativeEvent: { locationX?: number; locationY?: number; clientX?: number; clientY?: number; pointerType?: string };
  currentTarget?: unknown;
}

export function pointerIn(event: PointerEventLike, host?: PointerHost | null): { x: number; y: number; width?: number } | null {
  const { locationX, locationY, clientX, clientY } = event.nativeEvent;
  const target = (host ?? event.currentTarget) as PointerHost | undefined;
  if (clientX !== undefined && clientY !== undefined && target?.getBoundingClientRect) {
    const box = target.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top, width: box.width };
  }
  if (locationX !== undefined && locationY !== undefined) return { x: locationX, y: locationY };
  return null;
}

export function angleIndex(x: number, y: number, size: number, inner: number, shares: readonly number[]): number | null {
  const center = size / 2;
  const dx = x - center;
  const dy = y - center;
  const distance = Math.hypot(dx, dy);
  if (distance > center || distance < inner) return null;
  const turn = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
  const at = turn / (Math.PI * 2);
  let start = 0;
  for (let index = 0; index < shares.length; index += 1) {
    const end = start + (shares[index] ?? 0);
    if (at >= start && at < end) return index;
    start = end;
  }
  return null;
}

export function hoverOnly(event: PointerEventLike): boolean {
  return event.nativeEvent.pointerType !== "touch" && event.nativeEvent.pointerType !== "pen";
}

export function spanIndex(x: number, width: number, shares: readonly number[], gap = 0): number | null {
  const drawn = shares.filter((share) => share > 0).length;
  const usable = width - gap * Math.max(drawn - 1, 0);
  if (usable <= 0 || x < 0 || x > width) return null;
  let start = 0;
  let last: number | null = null;
  for (let index = 0; index < shares.length; index += 1) {
    if (!(shares[index]! > 0)) continue;
    const end = start + shares[index]! * usable;
    if (x <= end + gap / 2) return index;
    start = end + gap;
    last = index;
  }
  return last;
}
