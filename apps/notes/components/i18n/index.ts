import { setErrorTranslator, useUpdateUserSettings, useUserSettings } from "@fm/api";
import { useAuth } from "@fm/auth";
import { createAppI18n, type SharedKey, type WithShared } from "@fm/i18n";
import { defaultUiTranslate, organic, UiLabelsProvider } from "@fm/ui";

import { en } from "./translations/en.ts";
import { uk } from "./translations/uk.ts";

export type TranslationKey = keyof WithShared<typeof en> | SharedKey;

export const { I18nProvider, useI18n, bootT, deviceLocale, savedLocale } = createAppI18n<typeof en>({
  app: "notes",
  dictionaries: { en, uk },
  bootBackground: organic.bg,
  account: { useAuth, useUserSettings, useUpdateUserSettings },
  labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate },
  errors: setErrorTranslator,
});

export type Translate = ReturnType<typeof useI18n>["t"];

export { type Locale } from "@fm/i18n";
export { strings } from "./strings.ts";
export { relative, stamp, shortDate, longDate, bucket, toDate } from "./format.ts";
