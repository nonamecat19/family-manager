import { en } from "./catalog/en.ts";
import { uk } from "./catalog/uk.ts";
import { FORMAT_TAGS, type Locale } from "./languages.ts";
import { interpolate, selectPlural } from "./plural.ts";
import type { Leaf } from "./schema.ts";

const catalogs: Record<Locale, Record<keyof typeof en, Leaf>> = { en, uk };

const MINOR_UNITS: Record<string, number> = {
  BHD: 3,
  CLP: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

export const currencyDigits = (currencyCode: string): number => MINOR_UNITS[currencyCode.toUpperCase()] ?? 2;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type DateInput = Date | number;

export interface MoneyInput {
  amountMinor: number;
  currencyCode: string;
}

export interface MoneyOptions {
  signDisplay?: "auto" | "always" | "never";
  hideSymbol?: boolean;
}

export interface Formatters {
  date: (value: DateInput) => string;
  shortDate: (value: DateInput) => string;
  dayMonth: (value: DateInput) => string;
  weekdayShort: (value: DateInput) => string;
  weekdayDate: (value: DateInput) => string;
  monthName: (month: number) => string;
  time: (value: DateInput) => string;
  dateTime: (value: DateInput) => string;
  relativeTime: (value: DateInput, now?: DateInput) => string;
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  percent: (ratio: number, maximumFractionDigits?: number) => string;
  money: (value: MoneyInput, options?: MoneyOptions) => string;
  list: (items: readonly string[]) => string;
}

export function createFormatters(locale: Locale, timeZone: string): Formatters {
  const tag = FORMAT_TAGS[locale];

  const dates = (options: Intl.DateTimeFormatOptions) => {
    let formatter: Intl.DateTimeFormat | undefined;
    return (value: DateInput) => {
      formatter ??= new Intl.DateTimeFormat(tag, { ...options, timeZone });
      return formatter.format(value);
    };
  };

  let months: Intl.DateTimeFormat | undefined;
  const monthName = (month: number): string => {
    months ??= new Intl.DateTimeFormat(tag, { month: "long", timeZone: "UTC" });
    return months.format(Date.UTC(2001, month - 1, 15));
  };

  const calendarDay = (value: DateInput): number => {
    const parts = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      timeZone,
    }).formatToParts(value);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(part("year"), part("month") - 1, part("day")) / DAY;
  };

  const phrase = (key: keyof typeof en, params: Record<string, string | number> = {}): string => {
    const leaf = catalogs[locale][key];
    if (typeof leaf === "string") return interpolate(leaf, params);
    return selectPlural(locale, Number(params.count), leaf, params);
  };

  const relativeTime = (value: DateInput, now: DateInput = Date.now()): string => {
    const delta = Number(value) - Number(now);
    const size = Math.abs(delta);
    const direction = delta < 0 ? "ago" : "in";
    if (size < MINUTE) return phrase("time.now");
    if (size < HOUR) return phrase(`time.${direction}.minute`, { count: Math.floor(size / MINUTE) });
    const days = size < DAY ? 0 : Math.abs(calendarDay(value) - calendarDay(now));
    if (days === 0) return phrase(`time.${direction}.hour`, { count: Math.floor(size / HOUR) });
    if (days === 1) return phrase(delta < 0 ? "time.yesterday" : "time.tomorrow");
    if (days < 30) return phrase(`time.${direction}.day`, { count: days });
    if (days < 365) return phrase(`time.${direction}.month`, { count: Math.floor(days / 30) });
    return phrase(`time.${direction}.year`, { count: Math.floor(days / 365) });
  };

  return {
    date: dates({ day: "numeric", month: "long", year: "numeric" }),
    shortDate: dates({ day: "numeric", month: "short" }),
    dayMonth: dates({ day: "numeric", month: "long" }),
    weekdayShort: dates({ weekday: "short" }),
    weekdayDate: dates({ weekday: "long", day: "numeric", month: "long" }),
    monthName,
    time: dates({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    dateTime: dates({
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
    relativeTime,
    number: (value, options) => new Intl.NumberFormat(tag, options).format(value),
    percent: (ratio, maximumFractionDigits = 0) =>
      new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits }).format(ratio),
    money: ({ amountMinor, currencyCode }, options = {}) => {
      const digits = currencyDigits(currencyCode);
      return new Intl.NumberFormat(tag, {
        style: options.hideSymbol ? "decimal" : "currency",
        currency: currencyCode,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        signDisplay: options.signDisplay ?? "auto",
      }).format((options.signDisplay === "never" ? Math.abs(amountMinor) : amountMinor) / 10 ** digits);
    },
    list: (items) => {
      if (items.length < 2) return items.join("");
      return phrase("list.and", { head: items.slice(0, -1).join(", "), tail: items.at(-1) ?? "" });
    },
  };
}
