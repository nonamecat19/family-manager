import assert from "node:assert/strict";
import { test } from "node:test";

import { minorUnits } from "../../api/src/money.ts";
import { createFormatters, currencyDigits } from "./format.ts";

const uk = createFormatters("uk", "Europe/Kyiv");
const en = createFormatters("en", "Europe/Kyiv");
const instant = Date.UTC(2026, 11, 7, 12, 5);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const spaces = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

test("dates put the day first and use a 24-hour clock", () => {
  assert.equal(en.date(instant), "7 December 2026");
  assert.equal(spaces(uk.date(instant)), "7 грудня 2026 р.");
  assert.equal(en.shortDate(instant), "7 Dec");
  assert.equal(en.time(instant), "14:05");
  assert.equal(uk.time(instant), "14:05");
});

test("month and weekday names take the case the language needs", () => {
  assert.equal(en.dayMonth(instant), "7 December");
  assert.equal(spaces(uk.dayMonth(instant)), "7 грудня");
  assert.equal(en.monthName(12), "December");
  assert.equal(uk.monthName(12), "грудень");
  assert.equal(uk.monthName(1), "січень");
  assert.equal(en.weekdayShort(instant), "Mon");
  assert.equal(uk.weekdayShort(instant), "пн");
  assert.match(spaces(en.weekdayDate(instant)), /^Monday,? 7 December$/);
  assert.equal(spaces(uk.weekdayDate(instant)), "понеділок, 7 грудня");
});

test("the time zone decides the day and the hour", () => {
  const lateEvening = Date.UTC(2026, 11, 7, 23, 30);
  assert.equal(en.date(lateEvening), "8 December 2026");
  assert.equal(createFormatters("en", "UTC").date(lateEvening), "7 December 2026");
  assert.equal(createFormatters("en", "America/New_York").time(lateEvening), "18:30");
  assert.match(en.dateTime(lateEvening), /^8 Dec 2026.*01:30$/);
});

test("numbers, percents and money follow the locale, the currency follows the amount", () => {
  assert.equal(en.number(1234.5, { minimumFractionDigits: 2 }), "1,234.50");
  assert.equal(spaces(uk.number(1234.5, { minimumFractionDigits: 2 })), "1 234,50");
  assert.equal(en.percent(0.25), "25%");
  assert.equal(spaces(uk.percent(0.125, 1)), "12,5%");
  assert.match(spaces(uk.money({ amountMinor: 123450, currencyCode: "UAH" })), /^1 234,50 (₴|грн)$/);
  assert.equal(en.money({ amountMinor: 500, currencyCode: "JPY" }), "JP¥500");
  assert.equal(
    en.money({ amountMinor: 1500, currencyCode: "USD" }, { hideSymbol: true, signDisplay: "always" }),
    "+15.00",
  );
  assert.equal(en.money({ amountMinor: -1500, currencyCode: "USD" }, { hideSymbol: true, signDisplay: "never" }), "15.00");
});

test("minor units match the ones @fm/api stores amounts in", () => {
  for (const code of Intl.supportedValuesOf("currency")) {
    assert.equal(currencyDigits(code), minorUnits(code), code);
  }
});

test("relative time agrees with CLDR wording in both languages", () => {
  for (const [formatters, tag] of [[uk, "uk-UA"], [en, "en-GB"]] as const) {
    const oracle = new Intl.RelativeTimeFormat(tag, { numeric: "always" });
    const check = (offset: number, count: number, unit: Intl.RelativeTimeFormatUnit) =>
      assert.equal(formatters.relativeTime(instant + offset, instant), oracle.format(count, unit));
    for (const count of [1, 2, 5, 11, 21]) {
      for (const sign of [-1, 1]) {
        check(sign * count * MINUTE, sign * count, "minute");
        if (count > 1) check(sign * count * DAY, sign * count, "day");
      }
    }
    check(-3 * HOUR, -3, "hour");
    check(-90 * DAY, -3, "month");
    check(800 * DAY, 2, "year");
  }
});

test("relative time names now, yesterday and tomorrow by calendar day", () => {
  assert.equal(uk.relativeTime(instant - 30_000, instant), "щойно");
  assert.equal(en.relativeTime(instant - DAY, instant), "yesterday");
  assert.equal(uk.relativeTime(instant + DAY, instant), "завтра");
  const lateOnTheFifth = Date.UTC(2026, 11, 5, 23, 0);
  assert.equal(en.relativeTime(lateOnTheFifth, instant), "yesterday");
  assert.equal(createFormatters("en", "UTC").relativeTime(lateOnTheFifth, instant), "2 days ago");
});

test("lists join with the language's own conjunction", () => {
  assert.equal(en.list([]), "");
  assert.equal(en.list(["a"]), "a");
  assert.equal(en.list(["a", "b"]), "a and b");
  assert.equal(uk.list(["a", "b", "c"]), "a, b і c");
});
