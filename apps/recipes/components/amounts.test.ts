import assert from "node:assert/strict";
import { test } from "node:test";

import { localizeAmount, scaleAmount } from "./organic/scale.ts";

const comma = (value: number, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat("uk-UA", options).format(value);

test("a scaled amount uses the decimal mark of the language", () => {
  assert.equal(scaleAmount("1,5", 3, comma), "4,5");
  assert.equal(scaleAmount("0.333 cup", 2, comma), "0,67 cup");
  assert.equal(scaleAmount("600", 2, comma), "1200");
});

test("an amount that is not scaled or not a number stays as typed", () => {
  assert.equal(scaleAmount("1.5", 1, comma), "1.5");
  assert.equal(scaleAmount("a pinch", 2, comma), "a pinch");
});

test("a total from the server is written for the language without its trailing zeros", () => {
  assert.equal(localizeAmount("0.750000000000000000000 kg", comma), "0,75 kg");
  assert.equal(localizeAmount("1200", comma), "1200");
  assert.equal(localizeAmount("a pinch", comma), "a pinch");
});
