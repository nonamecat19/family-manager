import { organicDarkTheme } from "./dark.ts";
import type { SchemeName, Theme } from "./theme.ts";
import { organicTheme } from "./themes.ts";

export type ThemePreference = SchemeName | "system";

export function resolveScheme(preference: ThemePreference, system: string | null | undefined): SchemeName {
  if (preference !== "system") return preference;
  return system === "dark" ? "dark" : "light";
}

export function inScheme(theme: Theme, scheme: SchemeName): Theme {
  if (theme.scheme === scheme) return theme;
  const source = scheme === "dark" ? organicDarkTheme : organicTheme;
  return {
    ...theme,
    scheme,
    bg: source.bg,
    surface: source.surface,
    text: source.text,
    muted: source.muted,
    divider: source.divider,
    neutral: source.neutral,
    accent: source.accent,
    accent2: source.accent2,
    danger: source.danger,
    accentFg: source.accentFg,
    dangerFg: source.dangerFg,
  };
}
