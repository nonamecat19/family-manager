import { chartSeries, colors, typography } from "./roles.ts";

export { colors };

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  "2xl": 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  full: 9999,
} as const;

export const fontSize = {
  caption: typography.caption.size,
  body: typography.body.size,
  title: typography.title.size,
  display: typography.display.size,
  amount: typography.amount.size,
} as const;

export const categoryPalette = chartSeries;

export type ColorToken = keyof typeof colors;
export type SpacingToken = keyof typeof spacing;
