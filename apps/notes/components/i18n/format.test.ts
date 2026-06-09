import assert from "node:assert/strict";
import { test } from "node:test";

import { dateLabels } from "./format.ts";

const labels = dateLabels(
  (key, params) => (params ? `${key}:${params.count}` : key),
  {
    date: () => "date",
    shortDate: () => "shortDate",
    weekdayShort: () => "weekday",
    time: () => "time",
  },
);

const now = Date.UTC(2026, 11, 8, 12);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function at(ago: number) {
  const millis = now - ago;
  return { seconds: BigInt(Math.floor(millis / 1000)), nanos: 0 } as Parameters<typeof labels.relative>[0];
}

test("recent changes read as an age, older ones as a date", () => {
  assert.equal(labels.relative(at(0), now), "time.justNow");
  assert.equal(labels.relative(at(5 * MINUTE), now), "time.minutesAgo:5");
  assert.equal(labels.relative(at(180 * MINUTE), now), "time.hoursAgo:3");
  assert.equal(labels.relative(at(DAY), now), "time.yesterday");
  assert.equal(labels.relative(at(3 * DAY), now), "weekday");
  assert.equal(labels.relative(at(30 * DAY), now), "shortDate");
});

test("a stamp in the list is shorter", () => {
  assert.equal(labels.stamp(at(0), now), "time.minutes:1");
  assert.equal(labels.stamp(at(180 * MINUTE), now), "time");
  assert.equal(labels.stamp(at(30 * DAY), now), "shortDate");
});

test("a missing timestamp says nothing", () => {
  assert.equal(labels.relative(undefined, now), "");
  assert.equal(labels.longDate(undefined), "");
});
