import { accent, accent2, neutral } from "./palette.ts";
import { chartSeries, colors, surfaceRadius } from "./roles.ts";
import type { Theme } from "./theme.ts";

export const organicTheme: Theme = {
  name: "organic",
  scheme: "light",

  bg: colors.bg,
  surface: colors.surface,
  text: colors.fg,
  muted: colors.muted,
  divider: colors.divider,
  scrim: colors.scrim,
  accentSoft: accent[100],

  neutral,
  accent: { ...accent, DEFAULT: colors.primary },
  accent2,

  income: colors.income,
  expense: colors.expense,
  transfer: colors.transfer,

  series: chartSeries,

  danger: colors.danger,
  accentFg: colors.primaryFg,
  dangerFg: colors.dangerFg,

  radius: { ...surfaceRadius },
  fieldStyle: "filled",
  labelCase: "sentence",
};

export const themes = { organic: organicTheme } as const;

export type ThemeName = keyof typeof themes;
