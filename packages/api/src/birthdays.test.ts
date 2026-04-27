import assert from "node:assert/strict";
import { test } from "node:test";

import { birthdayAge, shouldDisplayBirthdayAge } from "./birthdays.ts";

test("birthday age is hidden when the birth year is unknown", () => {
  const birthday = { year: 0, turningAge: 12 };

  assert.equal(birthdayAge(birthday), undefined);
  assert.equal(shouldDisplayBirthdayAge(birthday), false);
});

test("a known birthday can display turning age zero", () => {
  const birthday = { year: 2026, turningAge: 0 };

  assert.equal(birthdayAge(birthday), 0);
  assert.equal(shouldDisplayBirthdayAge(birthday), true);
});
