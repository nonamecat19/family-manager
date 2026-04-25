import { interpolate } from "@fm/i18n";

import { deviceLocale, savedLocale } from "../i18n/index.ts";
import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";

const dictionaries = { en, uk };

async function widgetLocale(): Promise<keyof typeof dictionaries> {
  try {
    return (await savedLocale()) ?? deviceLocale();
  } catch {
    return deviceLocale();
  }
}

export type WidgetKey = Extract<keyof typeof en, `widgets.${string}`>;

export type WidgetTranslate = (key: WidgetKey, params?: Record<string, string | number>) => string;

export async function widgetTranslator(): Promise<WidgetTranslate> {
  const dictionary = dictionaries[await widgetLocale()];
  return (key, params) => interpolate(dictionary[key] as string, params);
}
