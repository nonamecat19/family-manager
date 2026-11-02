import { organicDarkTheme } from "./dark.ts";
import type { Theme } from "./theme.ts";
import { organicTheme } from "./themes.ts";

export interface WidgetPalette {
  background: string;
  surface: string;
  title: string;
  text: string;
  muted: string;
  buttonBackground: string;
  buttonText: string;
}

export function widgetPalette(theme: Theme): WidgetPalette {
  return {
    background: theme.bg,
    surface: theme.surface,
    title: theme.accent[700],
    text: theme.text,
    muted: theme.muted,
    buttonBackground: theme.accent.DEFAULT,
    buttonText: theme.accentFg,
  };
}

export const widgetPalettes = {
  light: widgetPalette(organicTheme),
  dark: widgetPalette(organicDarkTheme),
};

export function renderWidgetPalettes(): string {
  return `${JSON.stringify(widgetPalettes, null, 2)}\n`;
}
