import { createFormatters, DEFAULT_LOCALE, type Formatters, type Locale } from "@fm/i18n";

let locale: Locale = DEFAULT_LOCALE;
let calendar: Formatters | null = null;

export function setKitLocale(next: Locale): void {
  if (next === locale) return;
  locale = next;
  calendar = null;
}

export function kitLocale(): Locale {
  return locale;
}

export function calendarFormat(): Formatters {
  calendar ??= createFormatters(locale, "UTC");
  return calendar;
}
