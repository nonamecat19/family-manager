import { accent, accent2, alpha, brick, charcoal, coral, cream, graphite, honey, ink, mist, neutral, ochre, paper, slate, white } from "./palette.ts";

export const colors = {
  primary: accent[700],
  primaryFg: white,
  primaryMuted: accent[200],
  launcher: accent.DEFAULT,

  income: accent2[700],
  expense: brick,
  transfer: slate,
  danger: brick,
  dangerFg: white,

  bg: cream,
  surface: neutral[100],
  border: neutral[300],
  divider: alpha(ink, 0.16),
  scrim: alpha(ink, 0.4),
  fg: ink,
  muted: neutral[700],

  bgDark: accent[900],
  surfaceDark: neutral[900],
  borderDark: neutral[800],
  fgDark: accent[100],
  mutedDark: neutral[400],
} as const;

export const chartSeries = [
  accent.DEFAULT,
  accent2.DEFAULT,
  accent[700],
  accent2[700],
  neutral[700],
  brick,
  ochre,
  slate,
] as const;

export const chartSeriesDark = [
  accent[400],
  accent2[400],
  accent[300],
  accent2[200],
  neutral[400],
  coral,
  honey,
  mist,
] as const;

export const crashColors = {
  bg: charcoal,
  fg: paper,
  border: graphite,
} as const;

export const fontFaces = {
  body: "NunitoSans_400Regular",
  medium: "NunitoSans_500Medium",
  semibold: "NunitoSans_600SemiBold",
  bold: "NunitoSans_700Bold",
  heavy: "NunitoSans_800ExtraBold",
  display: "Alegreya_800ExtraBold",
} as const;

export const typography = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 15, lineHeight: 22 },
  title: { size: 20, lineHeight: 26 },
  display: { size: 32, lineHeight: 38 },
  amount: { size: 28, lineHeight: 34 },
} as const;

export const surfaceRadius = { sm: 20, md: 26, lg: 36 } as const;

export const elevation = {
  card: { offsetY: 1, blur: 2, color: alpha(neutral[900], 0.14) },
  fab: { offsetY: 12, blur: 32, color: alpha(neutral[900], 0.22) },
} as const;

export const motion = {
  duration: { fast: 120, normal: 200, slow: 320 },
} as const;

export const size = {
  touchTarget: 44,
  icon: { sm: 16, md: 20, lg: 24 },
} as const;

export const breakpoint = {
  tablet: 768,
  desktop: 1024,
} as const;

export const zIndex = {
  base: 0,
  sticky: 10,
  overlay: 20,
  modal: 30,
  toast: 40,
} as const;
