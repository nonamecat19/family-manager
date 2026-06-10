import { useUpdateUserSettings, useUserSettings } from "@fm/api";
import { useAuth } from "@fm/auth";
import { createAppI18n } from "@fm/i18n";
import { defaultUiTranslate, UiLabelsProvider } from "@fm/ui";

import { organic } from "../kit/tokens.ts";
import { en } from "./translations/en.ts";
import { uk } from "./translations/uk.ts";

export type TranslationKey = keyof typeof en;

export type StaticTranslationKey = {
  [K in TranslationKey]: (typeof en)[K] extends string ? K : never;
}[TranslationKey];

export const { I18nProvider, useI18n, bootT, deviceLocale, savedLocale } = createAppI18n<typeof en>({
  app: "finance",
  dictionaries: { en, uk },
  bootBackground: organic.bg,
  account: { useAuth, useUserSettings, useUpdateUserSettings },
  labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate },
});

export { DEFAULT_LOCALE, LOCALES, type Locale } from "@fm/i18n";
export { localeFromTag, interpolate, selectPlural, type PluralForms } from "@fm/i18n";
