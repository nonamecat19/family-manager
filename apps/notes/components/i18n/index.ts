import { setErrorTranslator, useUpdateUserSettings, useUserSettings } from "@fm/api";
import { useAuth } from "@fm/auth";
import { createAppI18n, type WithShared } from "@fm/i18n";
import { defaultUiTranslate, organic, UiLabelsProvider } from "@fm/ui/notes-app";
import { useMemo } from "react";

import { dateLabels } from "./format.ts";
import { en } from "./translations/en.ts";
import { uk } from "./translations/uk.ts";

export type TranslationKey = keyof WithShared<typeof en>;

export const { I18nProvider, useI18n, useBootT, deviceLocale, headlessI18n } = createAppI18n<typeof en>({
  app: "notes",
  dictionaries: { en, uk },
  bootBackground: organic.bg,
  account: { useAuth, useUserSettings, useUpdateUserSettings },
  labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate },
  errors: setErrorTranslator,
});

export type Translate = ReturnType<typeof useI18n>["t"];

export { type Locale } from "@fm/i18n";
export function useDates() {
  const { t, format } = useI18n();
  return useMemo(() => dateLabels(t, format), [t, format]);
}

export { bucket, toDate } from "./format.ts";
