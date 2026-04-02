import { expect, waitFor } from "storybook/test";

import { MIN_TARGET } from "./Touchable.tsx";

function reach(element: HTMLElement): string {
  const rects = [element, ...Array.from(element.querySelectorAll<HTMLElement>("[aria-hidden]"))].map((node) => node.getBoundingClientRect());
  const height = Math.max(...rects.map((rect) => rect.bottom)) - Math.min(...rects.map((rect) => rect.top));
  const width = Math.max(...rects.map((rect) => rect.right)) - Math.min(...rects.map((rect) => rect.left));
  return height >= MIN_TARGET && width >= MIN_TARGET ? "ok" : `reaches only ${width.toFixed(1)}x${height.toFixed(1)}`;
}

export async function expectTarget(element: HTMLElement) {
  await waitFor(() => expect(reach(element)).toBe("ok"), { timeout: 4000 });
}

export async function expectFocusRing(element: HTMLElement) {
  await waitFor(() => expect(getComputedStyle(element).outlineStyle).toBe("solid"));
  await expect(Number.parseFloat(getComputedStyle(element).outlineWidth)).toBeGreaterThanOrEqual(2);
}
