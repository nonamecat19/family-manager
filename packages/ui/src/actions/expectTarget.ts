import { expect, waitFor } from "storybook/test";

import { MIN_TARGET } from "./Touchable.tsx";

function reach(element: HTMLElement): number {
  const [width = 0, height = 0] = (element.dataset.reach || "0x0").split("x").map(Number);
  return Math.min(width, height);
}

export async function expectTarget(element: HTMLElement) {
  await waitFor(() => expect(reach(element)).toBeGreaterThanOrEqual(MIN_TARGET), { timeout: 4000 });
}

export async function expectFocusRing(element: HTMLElement) {
  await waitFor(() => expect(getComputedStyle(element).outlineStyle).toBe("solid"));
  await expect(Number.parseFloat(getComputedStyle(element).outlineWidth)).toBeGreaterThanOrEqual(2);
}
