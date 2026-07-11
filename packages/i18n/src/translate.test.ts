import assert from "node:assert/strict";
import { test } from "node:test";

import { translate } from "./translate.ts";

const dictionary = {
  "a.hello": "Привіт, {name}",
  "a.days": { one: "{count} день", few: "{count} дні", many: "{count} днів", other: "{count} дня" },
};

test("a key is filled in and pluralized for its language", () => {
  assert.equal(translate(dictionary, "uk", "a.hello", { name: "Олю" }), "Привіт, Олю");
  assert.equal(translate(dictionary, "uk", "a.days", { count: 3 }), "3 дні");
  assert.equal(translate(dictionary, "uk", "a.days", { count: 11 }), "11 днів");
});

test("an unknown key shows itself and a plural without a count is a mistake", () => {
  assert.equal(translate(dictionary, "uk", "a.missing"), "a.missing");
  assert.throws(() => translate(dictionary, "uk", "a.days"), /count/);
});
