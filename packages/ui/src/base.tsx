import { fontFaces, organicTheme, type Theme } from "@fm/theme";

export const APP_FONT_FACES = fontFaces;

export const appTheme: Theme = { ...organicTheme, fonts: { ...APP_FONT_FACES } };
