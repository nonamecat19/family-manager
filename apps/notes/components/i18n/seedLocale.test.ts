import assert from "node:assert/strict";
import { test } from "node:test";

import { seedLocale } from "./seedLocale.ts";

test("an account choice of uk on an English device sends uk", () => {
  assert.equal(seedLocale({ accountLocale: "uk", accountChosen: true, accountSettled: true, localLocale: "en" }), "uk");
});

test("without an account choice the saved or device language is sent", () => {
  assert.equal(seedLocale({ accountLocale: "uk", accountChosen: false, accountSettled: true, localLocale: "en" }), "en");
  assert.equal(seedLocale({ accountLocale: undefined, accountChosen: false, accountSettled: true, localLocale: "uk" }), "uk");
});

test("nothing is sent until the account setting and the saved choice are known", () => {
  assert.equal(seedLocale({ accountLocale: undefined, accountChosen: false, accountSettled: false, localLocale: "en" }), null);
  assert.equal(seedLocale({ accountLocale: "en", accountChosen: true, accountSettled: true, localLocale: undefined }), null);
});
