import assert from "node:assert/strict";
import { test } from "node:test";

import { bootstrapHouseholdRequest } from "./householdRequest.ts";

test("BootstrapHousehold sends the locale the app resolved", () => {
  const request = bootstrapHouseholdRequest({ baseCurrencyCode: "UAH", timezone: "Europe/Kyiv", locale: "en" });
  assert.equal(request.locale, "en");
  assert.equal(request.seedDefaultTaxonomy, true);
});

test("BootstrapHousehold without a locale sends none and lets the server decide", () => {
  assert.equal(bootstrapHouseholdRequest({ baseCurrencyCode: "UAH", timezone: "Europe/Kyiv" }).locale, "");
});
