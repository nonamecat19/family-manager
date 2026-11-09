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
  const { name, radius, fieldStyle, labelCase, fonts } = theme;
  return { ...(scheme === "dark" ? organicDarkTheme : organicTheme), name, radius, fieldStyle, labelCase, fonts };
}
