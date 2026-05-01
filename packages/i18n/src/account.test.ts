import assert from "node:assert/strict";
import { test } from "node:test";

import { acceptsPendingChoice, accountLocale } from "./account.ts";

test("an account that saved a setting decides the language", () => {
  assert.equal(accountLocale({ locale: "en", updatedAt: {} }), "en");
  assert.equal(acceptsPendingChoice({ locale: "en", updatedAt: {} }), false);
});

test("the server default of a new account is not a setting", () => {
  assert.equal(accountLocale({ locale: "uk" }), null);
  assert.equal(acceptsPendingChoice({ locale: "uk" }), true);
});

test("nothing is decided before the settings arrive", () => {
  assert.equal(accountLocale(undefined), null);
  assert.equal(acceptsPendingChoice(undefined), false);
});
