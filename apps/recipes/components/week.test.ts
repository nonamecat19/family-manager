import assert from "node:assert/strict";
import { test } from "node:test";

import { buildWeek, weekRange } from "./organic/week.ts";

const name = (date: Date) => ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][date.getDay()]!;

test("the week runs from Monday to Sunday", () => {
  assert.deepEqual(weekRange(new Date(2026, 11, 7)), { from: "2026-12-07", to: "2026-12-13" });
  assert.deepEqual(weekRange(new Date(2026, 11, 13)), { from: "2026-12-07", to: "2026-12-13" });
  assert.deepEqual(weekRange(new Date(2027, 0, 1)), { from: "2026-12-28", to: "2027-01-03" });
});

test("days carry a capitalized weekday name", () => {
  const week = buildWeek(new Date(2026, 11, 9), name);
  assert.deepEqual(
    week.map((day) => day.name),
    ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
  );
  assert.deepEqual(
    week.map((day) => day.num),
    [7, 8, 9, 10, 11, 12, 13],
  );
});
