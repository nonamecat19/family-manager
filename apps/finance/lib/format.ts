import type { TranslationKey } from "../i18n/index.tsx";
import { calendarFormat, kitLocale } from "./locale.ts";


export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export function parseISO(iso: string): { year: number; month: number; day: number } {
  const [y = "1970", m = "01", d = "01"] = iso.slice(0, 10).split("-");
  return { year: Number(y), month: Number(m), day: Number(d) };
}

function utc(iso: string): number {
  const { year, month, day } = parseISO(iso);
  return Date.UTC(year, month - 1, day);
}

export function weekdayName(isoDay: number): string {
  return calendarFormat().weekdayShort(Date.UTC(2001, 0, isoDay));
}

export function monthNameInline(month: number): string {
  return calendarFormat().monthName(month);
}

export function monthName(month: number): string {
  const name = monthNameInline(month);
  return name.charAt(0).toLocaleUpperCase(kitLocale()) + name.slice(1);
}

export function monthTitle(year: number, month: number): string {
  return `${monthName(month)} ${year}`;
}

export function dayMonth(iso: string): string {
  return calendarFormat().dayMonth(utc(iso));
}

export function dayHeading(t: Translate, iso: string): string {
  return t("common.dayHeading", {
    date: dayMonth(iso),
    weekday: calendarFormat().weekdayShort(utc(iso)),
  });
}

export function relativeDay(t: Translate, iso: string, today: string): string {
  const days = Math.round((utc(today) - utc(iso)) / 86_400_000);
  if (days === 0) return t("common.today");
  if (days === 1) return t("common.yesterday");
  return t("common.daysAgo", { count: days });
}

export function shortDate(iso: string): string {
  return calendarFormat().shortDate(utc(iso));
}
