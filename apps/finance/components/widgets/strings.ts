import { interpolate, selectPlural } from "@fm/i18n";
import * as SecureStore from "expo-secure-store";

import { deviceLocale } from "../i18n/index.tsx";
import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";

const dictionaries = { en, uk };

async function widgetLocale(): Promise<keyof typeof dictionaries> {
  try {
    const stored = await SecureStore.getItemAsync("fm.finance.locale");
    if (stored === "en" || stored === "uk") return stored;
  } catch {
    return deviceLocale();
  }
  return deviceLocale();
}

export type WidgetTranslate = (key: keyof typeof en, params?: Record<string, string | number>) => string;

export async function widgetTranslator(): Promise<WidgetTranslate> {
  const locale = await widgetLocale();
  return (key, params) => {
    const leaf = dictionaries[locale][key];
    if (typeof leaf === "string") return interpolate(leaf, params);
    return selectPlural(locale, Number(params?.count ?? 0), leaf, params);
  };
}
