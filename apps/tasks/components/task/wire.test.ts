import assert from "node:assert/strict";
import { test } from "node:test";

import { assigneeInitials, daysUntilBirthday, dueWord, isBirthdayToday, pickerTime, wireTime } from "./wire.ts";

test("a picked time goes to the server as HH:mm:00, as the native picker sent it", () => {
  assert.equal(wireTime("09:05", ""), "09:05:00");
  assert.equal(wireTime("18:30", "07:00"), "18:30:00");
});

test("an untouched time goes back exactly as the server sent it", () => {
  assert.equal(wireTime("07:00", "07:00"), "07:00");
  assert.equal(wireTime("07:00", "07:00:00"), "07:00:00");
});

test("a cleared time is empty", () => {
  assert.equal(wireTime("", "07:00"), "");
});

test("the picker reads HH:mm out of the wire value", () => {
  assert.equal(pickerTime("07:00:00"), "07:00");
  assert.equal(pickerTime("07:00"), "07:00");
  assert.equal(pickerTime(""), "");
  assert.equal(pickerTime("7pm"), "");
});

test("assignee initials come from the member's name, never from the user id", () => {
  const initials = assigneeInitials([
    { userId: "2d9f6c1e-0000-4000-8000-000000000001", displayName: " olena " },
    { userId: "46b1a2c3-0000-4000-8000-000000000002", displayName: "Я" },
  ]);
  assert.equal(initials("2d9f6c1e-0000-4000-8000-000000000001"), "OL");
  assert.equal(initials("46b1a2c3-0000-4000-8000-000000000002"), "Я");
  assert.equal(initials("ab12cd00-0000-4000-8000-000000000003"), "");
});

test("birthdays count the days to the next one", () => {
  const now = new Date(2026, 5, 10, 15);
  assert.equal(daysUntilBirthday(10, 6, now), 0);
  assert.equal(daysUntilBirthday(11, 6, now), 1);
  assert.equal(daysUntilBirthday(9, 6, now), 364);
  assert.equal(isBirthdayToday(10, 6, now), true);
  assert.equal(isBirthdayToday(11, 6, now), false);
});

test("a deadline reads overdue, today, tomorrow or a date", () => {
  const now = new Date(2026, 5, 10, 15);
  assert.deepEqual(dueWord("2026-06-09", false, now), { word: "overdue" });
  assert.deepEqual(dueWord("2026-06-10", true, now), { word: "overdue" });
  assert.deepEqual(dueWord("2026-06-10", false, now), { word: "today" });
  assert.deepEqual(dueWord("2026-06-11", false, now), { word: "tomorrow" });
  const later = dueWord("2027-01-02", false, now);
  assert.ok("date" in later && later.thisYear === false);
});
