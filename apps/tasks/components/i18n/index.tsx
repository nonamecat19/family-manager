import { setErrorTranslator, useUpdateUserSettings, useUserSettings } from "@fm/api";
import { useAuth } from "@fm/auth";
import { createAppI18n, type SharedKey, type StaticKey, type WithShared } from "@fm/i18n";
import { defaultUiTranslate, UiLabelsProvider } from "@fm/ui";

import { organic } from "../kit/tokens.ts";
import { en } from "./translations/en.ts";
import { uk } from "./translations/uk.ts";

export type TranslationKey = keyof typeof en | SharedKey;

export type StaticTranslationKey = StaticKey<WithShared<typeof en>>;

export const { I18nProvider, useI18n, useBootT, deviceLocale, headlessI18n } = createAppI18n<typeof en>({
  app: "tasks",
  dictionaries: { en, uk },
  bootBackground: organic.bg,
  account: { useAuth, useUserSettings, useUpdateUserSettings },
  labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate },
  errors: setErrorTranslator,
});

export { DEFAULT_LOCALE, LOCALES, type Locale } from "@fm/i18n";
export { localeFromTag, interpolate, selectPlural, type PluralForms } from "@fm/i18n";
