import { STATE_LAYER } from "./palette.ts";
import type { Theme } from "./theme.ts";

export const AA_TEXT_CONTRAST = 4.5;

export const AA_NON_TEXT_CONTRAST = 3;

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export interface TextPair {
  name: string;
  fg: string;
  bg: string;
}

export function textPairs(theme: Theme): TextPair[] {
  const onSurfaces = { text: theme.text, muted: theme.muted, danger: theme.danger, accent: theme.accent.DEFAULT, income: theme.income, expense: theme.expense, transfer: theme.transfer };
  const surfaces = { bg: theme.bg, surface: theme.surface };
  return [
    ...Object.entries(onSurfaces).flatMap(([foreground, fg]) =>
      Object.entries(surfaces).map(([background, bg]) => ({ name: `${foreground} on ${background}`, fg, bg })),
    ),
    { name: "text on accentSoft", fg: theme.text, bg: theme.accentSoft },
    { name: "neutral 700 on accentSoft", fg: theme.neutral[700], bg: theme.accentSoft },
    { name: "accent 800 on accentSoft", fg: theme.accent[800], bg: theme.accentSoft },
    { name: "text on accent 200", fg: theme.text, bg: theme.accent[200] },
    { name: "text on neutral 200", fg: theme.text, bg: theme.neutral[200] },
    { name: "neutral 700 on bg", fg: theme.neutral[700], bg: theme.bg },
    { name: "neutral 700 on surface", fg: theme.neutral[700], bg: theme.surface },
    { name: "neutral 700 on neutral 200", fg: theme.neutral[700], bg: theme.neutral[200] },
    { name: "accent 800 on surface", fg: theme.accent[800], bg: theme.surface },
    { name: "accent2 800 on accent2 100", fg: theme.accent2[800], bg: theme.accent2[100] },
    { name: "accent2 800 on accent2 200", fg: theme.accent2[800], bg: theme.accent2[200] },
    { name: "accent2 700 on accent2 100", fg: theme.accent2[700], bg: theme.accent2[100] },
    { name: "accent2 900 on accent2 200", fg: theme.accent2[900], bg: theme.accent2[200] },
    { name: "accentFg on accent", fg: theme.accentFg, bg: theme.accent.DEFAULT },
    { name: "dangerFg on danger", fg: theme.dangerFg, bg: theme.danger },
    { name: "muted on neutral 100", fg: theme.muted, bg: theme.neutral[100] },
    { name: "accent 700 on neutral 100", fg: theme.accent[700], bg: theme.neutral[100] },
    { name: "income on neutral 100", fg: theme.income, bg: theme.neutral[100] },
    { name: "expense on neutral 100", fg: theme.expense, bg: theme.neutral[100] },
    { name: "muted on accentSoft", fg: theme.muted, bg: theme.accentSoft },
  ];
}

export function over(top: string, opacity: number, ground: string): string {
  const mix = [1, 3, 5].map((start) => {
    const upper = parseInt(top.slice(start, start + 2), 16);
    const lower = parseInt(ground.slice(start, start + 2), 16);
    return Math.round(upper * opacity + lower * (1 - opacity))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${mix.join("")}`;
}

export function actionPairs(theme: Theme): TextPair[] {
  const looks: TextPair[] = [
    { name: "accentFg on accent", fg: theme.accentFg, bg: theme.accent.DEFAULT },
    { name: "dangerFg on danger", fg: theme.dangerFg, bg: theme.danger },
    { name: "text on neutral 200", fg: theme.text, bg: theme.neutral[200] },
    { name: "neutral 700 on neutral 200", fg: theme.neutral[700], bg: theme.neutral[200] },
    { name: "text on neutral 100", fg: theme.text, bg: theme.neutral[100] },
    { name: "accent 700 on bg", fg: theme.accent[700], bg: theme.bg },
    { name: "accent 700 on surface", fg: theme.accent[700], bg: theme.surface },
    { name: "neutral 700 on bg", fg: theme.neutral[700], bg: theme.bg },
    { name: "danger on bg", fg: theme.danger, bg: theme.bg },
    { name: "danger on surface", fg: theme.danger, bg: theme.surface },
    { name: "text on surface", fg: theme.text, bg: theme.surface },
    { name: "accent2 800 on accent2 200", fg: theme.accent2[800], bg: theme.accent2[200] },
  ];
  return [
    ...looks,
    ...Object.entries(STATE_LAYER).flatMap(([state, opacity]) =>
      looks.map((pair) => ({ name: `${pair.name} while ${state}`, fg: pair.fg, bg: over(theme.text, opacity, pair.bg) })),
    ),
  ];
}

export function ringPairs(theme: Theme): TextPair[] {
  return [theme.bg, theme.surface, theme.neutral[200]].map((bg) => ({ name: `focus ring on ${bg}`, fg: theme.accent[700], bg }));
}

export function controlPairs(theme: Theme): TextPair[] {
  const grounds = { bg: theme.bg, surface: theme.surface };
  const marks = {
    "unchecked box edge": theme.neutral[700],
    "switch and slider track": theme.neutral[600],
    "checked fill": theme.accent.DEFAULT,
  };
  return [
    ...Object.entries(marks).flatMap(([mark, fg]) =>
      Object.entries(grounds).map(([ground, bg]) => ({ name: `${mark} on ${ground}`, fg, bg })),
    ),
    { name: "progress fill on its track", fg: theme.accent[700], bg: theme.neutral[300] },
  ];
}

export function seriesPairs(theme: Theme): TextPair[] {
  const grounds = { bg: theme.bg, surface: theme.surface, "neutral 100": theme.neutral[100] };
  return theme.series.flatMap((fg, index) =>
    Object.entries(grounds).map(([ground, bg]) => ({ name: `series ${index} on ${ground}`, fg, bg })),
  );
}

export function fieldTextPairs(theme: Theme): TextPair[] {
  return [
    { name: "neutral 700 on surface", fg: theme.neutral[700], bg: theme.surface },
    { name: "neutral 700 on neutral 100", fg: theme.neutral[700], bg: theme.neutral[100] },
    { name: "neutral 700 on neutral 200", fg: theme.neutral[700], bg: theme.neutral[200] },
    { name: "text on accentSoft", fg: theme.text, bg: theme.accentSoft },
    { name: "muted on bg", fg: theme.muted, bg: theme.bg },
    { name: "danger on bg", fg: theme.danger, bg: theme.bg },
  ];
}
