import * as Localization from "expo-localization";

import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, matchLocale, type Locale } from "./languages.ts";

export function deviceLocale(): Locale {
  const [primary] = Localization.getLocales();
  return matchLocale(primary?.languageTag ?? primary?.languageCode) ?? DEFAULT_LOCALE;
}

export function deviceTimeZone(): string {
  return Localization.getCalendars()[0]?.timeZone ?? DEFAULT_TIME_ZONE;
}
