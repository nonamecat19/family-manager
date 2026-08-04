import type { Theme } from "./theme.ts";

export const AA_TEXT_CONTRAST = 4.5;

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
  const onSurfaces = { text: theme.text, muted: theme.muted, danger: theme.danger, accent: theme.accent.DEFAULT };
  const surfaces = { bg: theme.bg, surface: theme.surface };
  return [
    ...Object.entries(onSurfaces).flatMap(([foreground, fg]) =>
      Object.entries(surfaces).map(([background, bg]) => ({ name: `${foreground} on ${background}`, fg, bg })),
    ),
    { name: "accentFg on accent", fg: theme.accentFg, bg: theme.accent.DEFAULT },
    { name: "dangerFg on danger", fg: theme.dangerFg, bg: theme.danger },
  ];
}
