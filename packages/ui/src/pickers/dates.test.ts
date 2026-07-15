import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  clampDate,
  endOfWeek,
  formatDate,
  formatMonth,
  formatTime,
  isIsoDate,
  isoFromLocal,
  isTimeOfDay,
  localDate,
  monthGrid,
  parseTimeOfDay,
  startOfWeek,
  timeFromLocal,
  localTime,
  uses24Hour,
  weekdayNames,
  weekStart,
} from "./dates.ts";

describe("plain dates", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-2-1")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });

  it("moves by days and months across boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2026-03-31", 12)).toBe("2027-03-31");
  });

  it("finds the week around a day for both week starts", () => {
    expect(startOfWeek("2026-12-10", 1)).toBe("2026-12-07");
    expect(endOfWeek("2026-12-10", 1)).toBe("2026-12-13");
    expect(startOfWeek("2026-12-10", 0)).toBe("2026-12-06");
    expect(startOfWeek("2026-12-07", 1)).toBe("2026-12-07");
  });

  it("lays a month out in six weeks from the week start", () => {
    const monday = monthGrid(2026, 3, 1);
    expect(monday).toHaveLength(6);
    expect(monday[0]?.[0]).toBe("2026-02-23");
    expect(monday[0]?.[6]).toBe("2026-03-01");
    const sunday = monthGrid(2026, 3, 0);
    expect(sunday[0]?.[0]).toBe("2026-03-01");
  });

  it("clamps to the allowed range", () => {
    expect(clampDate("2026-01-01", "2026-02-01")).toBe("2026-02-01");
    expect(clampDate("2026-05-01", undefined, "2026-04-30")).toBe("2026-04-30");
    expect(clampDate("2026-03-03", "2026-02-01", "2026-04-30")).toBe("2026-03-03");
  });

  it("keeps the calendar day when converting through a local Date", () => {
    for (const value of ["2026-03-29", "2026-10-25", "2026-01-01", "2026-12-31"]) {
      expect(isoFromLocal(localDate(value))).toBe(value);
    }
  });
});

describe("locale", () => {
  it("starts Ukrainian weeks on Monday", () => {
    expect(weekStart("uk")).toBe(1);
    expect(weekStart("uk-UA")).toBe(1);
    expect(weekStart("en")).toBe(1);
    expect(weekStart("en-US")).toBe(0);
  });

  it("names weekdays from the week start", () => {
    const uk = weekdayNames("uk", 1);
    expect(uk[0]?.long).toBe("Понеділок");
    expect(uk[6]?.long).toBe("Неділя");
    const us = weekdayNames("en-US", 0);
    expect(us[0]?.long).toBe("Sunday");
  });

  it("formats dates and month headings in the locale", () => {
    expect(formatDate("2026-12-07", "en")).toBe("7 December 2026");
    expect(formatDate("2026-12-07", "uk")).toMatch(/^7 грудня 2026/);
    expect(formatMonth(2026, 12, "uk")).toMatch(/^Грудень 2026/);
    expect(formatMonth(2026, 12, "en")).toBe("December 2026");
    expect(formatDate("", "en")).toBe("");
  });

  it("formats times in the locale clock", () => {
    expect(formatTime("14:05", "uk")).toBe("14:05");
    expect(formatTime("14:05", "en")).toBe("14:05");
    expect(uses24Hour("uk")).toBe(true);
    expect(uses24Hour("en-US")).toBe(false);
  });
});

describe("time of day", () => {
  it("accepts HH:mm and the HH:mm:ss the service stores", () => {
    expect(isTimeOfDay("09:30")).toBe(true);
    expect(isTimeOfDay("09:30:00")).toBe(true);
    expect(isTimeOfDay("24:00")).toBe(false);
    expect(isTimeOfDay("9:30")).toBe(false);
    expect(parseTimeOfDay("23:59:00")).toEqual({ hours: 23, minutes: 59 });
  });

  it("converts through a local Date without seconds", () => {
    expect(timeFromLocal(localTime("07:45:00"))).toBe("07:45");
  });
});
