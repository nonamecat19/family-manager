import { accent, accent2, alpha, coral, ink, mist } from "./palette.ts";
import { chartSeriesDark, colors } from "./roles.ts";
import type { AccentRamp, Ramp, Theme } from "./theme.ts";
import { organicTheme } from "./themes.ts";

function inverted(ramp: Ramp): Ramp {
  return {
    100: ramp[900],
    200: ramp[800],
    300: ramp[700],
    400: ramp[600],
    500: ramp[500],
    600: ramp[400],
    700: ramp[300],
    800: ramp[200],
    900: ramp[100],
  };
}

function invertedAccent(ramp: AccentRamp): AccentRamp {
  return { ...inverted(ramp), DEFAULT: ramp[400] };
}

export const organicDarkTheme: Theme = {
  ...organicTheme,
  scheme: "dark",

  bg: colors.bgDark,
  surface: colors.surfaceDark,
  text: colors.fgDark,
  muted: colors.mutedDark,
  divider: alpha(colors.fgDark, 0.16),
  scrim: alpha(ink, 0.6),
  accentSoft: accent[800],

  neutral: inverted(organicTheme.neutral),
  accent: invertedAccent(accent),
  accent2: invertedAccent(accent2),

  income: accent2[300],
  expense: coral,
  transfer: mist,

  series: chartSeriesDark,

  danger: coral,
  accentFg: ink,
  dangerFg: ink,
};
