import type { Theme } from "@fm/theme";

import { seriesColor } from "../charts/series.ts";
import type { Tint } from "../tokens.ts";

function wrap(index: number, length: number): number {
  return ((index % length) + length) % length;
}

export function stepTint(t: Theme, step: number): Tint {
  const tints = [
    { bg: t.accent2[200], fg: t.accent2[800] },
    { bg: t.accent[200], fg: t.accent[800] },
    { bg: t.accent2[300], fg: t.accent2[900] },
    { bg: t.accent[300], fg: t.accent[900] },
    { bg: t.neutral[200], fg: t.neutral[900] },
    { bg: t.accent2[400], fg: t.accent2[900] },
    { bg: t.accent[400], fg: t.accent[900] },
    { bg: t.neutral[300], fg: t.neutral[900] },
  ];
  return tints[wrap(step, tints.length)]!;
}

export const TINT_STEPS = 8;

export function quietTint(t: Theme): Tint {
  return { bg: t.neutral[200], fg: t.neutral[700] };
}

export function stepColor(t: Theme, step: number): string {
  return seriesColor(t, step);
}
