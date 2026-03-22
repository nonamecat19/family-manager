import { interpolate, selectPlural } from "@fm/i18n";

import { deviceLocale, savedLocale } from "../i18n/index.tsx";
import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";

const dictionaries = { en, uk };

export async function widgetLocale(): Promise<keyof typeof dictionaries> {
  try {
    return (await savedLocale()) ?? deviceLocale();
  } catch {
    return deviceLocale();
  }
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
