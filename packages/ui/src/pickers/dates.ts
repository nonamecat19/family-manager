export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface PlainDate {
  year: number;
  month: number;
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const APP_TAGS: Record<string, string> = { uk: "uk-UA", en: "en-GB" };
const SUNDAY_REGIONS = new Set(["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IL", "IN", "PH", "ZA", "SA", "PE", "CO", "VE", "GT", "PA", "DO", "PR"]);

export function localeTag(locale: string): string {
  return APP_TAGS[locale.toLowerCase()] ?? locale;
}

function language(tag: string): string {
  return tag.toLowerCase().split(/[-_]/)[0] ?? "";
}

function region(tag: string): string {
  const parts = tag.split(/[-_]/).slice(1);
  return parts.find((part) => /^[A-Za-z]{2}$/.test(part))?.toUpperCase() ?? "";
}

export function weekStart(locale: string): Weekday {
  const tag = localeTag(locale);
  if (language(tag) === "uk") return 1;
  const first = intlFirstDay(tag);
  if (first !== null) return first;
  return SUNDAY_REGIONS.has(region(tag)) ? 0 : 1;
}

function intlFirstDay(tag: string): Weekday | null {
  try {
    const info = new Intl.Locale(tag) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const first = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay;
    return typeof first === "number" && first >= 1 && first <= 7 ? ((first % 7) as Weekday) : null;
  } catch {
    return null;
  }
}

export function parseIsoDate(value: string): PlainDate | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

export function isIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null;
}

export function isoDate(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function utc(value: string): number {
  const date = parseIsoDate(value);
  if (!date) throw new Error(`not a YYYY-MM-DD date: ${value}`);
  return Date.UTC(date.year, date.month - 1, date.day);
}

export function addDays(value: string, days: number): string {
  const date = new Date(utc(value));
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate() + days);
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addMonths(value: string, months: number): string {
  const date = parseIsoDate(value);
  if (!date) throw new Error(`not a YYYY-MM-DD date: ${value}`);
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return isoDate(year, month, Math.min(date.day, daysIn(year, month)));
}

export function weekdayOf(value: string): Weekday {
  return new Date(utc(value)).getUTCDay() as Weekday;
}

export function startOfWeek(value: string, first: Weekday): string {
  return addDays(value, -((weekdayOf(value) - first + 7) % 7));
}

export function endOfWeek(value: string, first: Weekday): string {
  return addDays(startOfWeek(value, first), 6);
}

export function monthGrid(year: number, month: number, first: Weekday): string[][] {
  const start = startOfWeek(isoDate(year, month, 1), first);
  return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)));
}

export function clampDate(value: string, min?: string, max?: string): string {
  if (min && isIsoDate(min) && value < min) return min;
  if (max && isIsoDate(max) && value > max) return max;
  return value;
}

export function inRange(value: string, min?: string, max?: string): boolean {
  return clampDate(value, min, max) === value;
}

export function todayIso(now: Date = new Date()): string {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function localDate(value: string): Date {
  const date = parseIsoDate(value);
  if (!date) return new Date();
  return new Date(date.year, date.month - 1, date.day, 12);
}

export function isoFromLocal(date: Date): string {
  return isoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function isTimeOfDay(value: string): boolean {
  return TIME_OF_DAY.test(value);
}

export function parseTimeOfDay(value: string): { hours: number; minutes: number } | null {
  const match = TIME_OF_DAY.exec(value);
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function timeOfDay(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function localTime(value: string, base: Date = new Date(2000, 0, 1, 12)): Date {
  const time = parseTimeOfDay(value);
  const date = new Date(base.getTime());
  if (time) date.setHours(time.hours, time.minutes, 0, 0);
  return date;
}

export function timeFromLocal(date: Date): string {
  return timeOfDay(date.getHours(), date.getMinutes());
}

function capitalize(text: string, tag: string): string {
  return text.charAt(0).toLocaleUpperCase(tag) + text.slice(1);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tag}|${JSON.stringify(options)}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" });
    formatters.set(key, found);
  }
  return found;
}

export function formatDate(value: string, locale: string): string {
  if (!isIsoDate(value)) return "";
  const tag = localeTag(locale);
  return formatter(tag, { day: "numeric", month: "long", year: "numeric" }).format(utc(value));
}

export function formatLongDate(value: string, locale: string): string {
  if (!isIsoDate(value)) return "";
  const tag = localeTag(locale);
  return formatter(tag, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(utc(value));
}

export function formatMonth(year: number, month: number, locale: string): string {
  const tag = localeTag(locale);
  return capitalize(formatter(tag, { month: "long", year: "numeric" }).format(Date.UTC(year, month - 1, 1)), tag);
}

export function weekdayNames(locale: string, first: Weekday): { short: string; long: string }[] {
  const tag = localeTag(locale);
  const sunday = Date.UTC(2023, 0, 1);
  return Array.from({ length: 7 }, (_, index) => {
    const at = sunday + ((first + index) % 7) * 86_400_000;
    return {
      short: capitalize(formatter(tag, { weekday: "short" }).format(at), tag),
      long: capitalize(formatter(tag, { weekday: "long" }).format(at), tag),
    };
  });
}

export function uses24Hour(locale: string): boolean {
  const options = formatter(localeTag(locale), { hour: "numeric" }).resolvedOptions();
  return options.hourCycle === "h23" || options.hourCycle === "h24" || options.hour12 === false;
}

export function formatTime(value: string, locale: string): string {
  const time = parseTimeOfDay(value);
  if (!time) return "";
  return formatter(localeTag(locale), { hour: "2-digit", minute: "2-digit" }).format(Date.UTC(2023, 0, 1, time.hours, time.minutes));
}
