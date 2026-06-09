import type { Timestamp } from "@bufbuild/protobuf/wkt";
import type { Formatters } from "@fm/i18n";

export function toDate(ts: Timestamp | undefined): Date | null {
  if (!ts) return null;
  return new Date(Number(ts.seconds) * 1000 + Math.floor(ts.nanos / 1e6));
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type ShortKey = "time.justNow" | "time.minutesAgo" | "time.hoursAgo" | "time.minutes" | "time.yesterday";

export function dateLabels(
  t: (key: ShortKey, params?: { count: number }) => string,
  format: Pick<Formatters, "date" | "shortDate" | "weekdayShort" | "time">,
) {
  return {
    relative(ts: Timestamp | undefined, now = Date.now()): string {
      const date = toDate(ts);
      if (!date) return "";
      const delta = now - date.getTime();
      if (delta < MINUTE) return t("time.justNow");
      if (delta < HOUR) return t("time.minutesAgo", { count: Math.floor(delta / MINUTE) });
      if (delta < DAY) return t("time.hoursAgo", { count: Math.floor(delta / HOUR) });
      if (delta < 2 * DAY) return t("time.yesterday");
      if (delta < 7 * DAY) return format.weekdayShort(date);
      return format.shortDate(date);
    },
    stamp(ts: Timestamp | undefined, now = Date.now()): string {
      const date = toDate(ts);
      if (!date) return "";
      const delta = now - date.getTime();
      if (delta < HOUR) return t("time.minutes", { count: Math.max(1, Math.floor(delta / MINUTE)) });
      if (delta < DAY) return format.time(date);
      if (delta < 7 * DAY) return format.weekdayShort(date);
      return format.shortDate(date);
    },
    longDate(ts: Timestamp | undefined): string {
      const date = toDate(ts);
      return date ? format.date(date) : "";
    },
  };
}

export function bucket(ts: Timestamp | undefined, now = Date.now()): "today" | "week" | "older" {
  const date = toDate(ts);
  if (!date) return "older";
  const delta = now - date.getTime();
  if (delta < DAY) return "today";
  if (delta < 7 * DAY) return "week";
  return "older";
}
