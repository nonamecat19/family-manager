import assert from "node:assert/strict";
import { test } from "node:test";

import { currencyDigits } from "./currency.ts";

const NON_DECIMAL: Record<string, number> = {
  BHD: 3,
  CLP: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

test("currencyDigits knows the 19 non-decimal currencies in any case", () => {
  for (const [code, digits] of Object.entries(NON_DECIMAL)) {
    assert.equal(currencyDigits(code), digits, code);
    assert.equal(currencyDigits(code.toLowerCase()), digits, code);
  }
});

test("currencyDigits gives two for every other currency", () => {
  for (const code of Intl.supportedValuesOf("currency")) {
    if (!(code in NON_DECIMAL)) assert.equal(currencyDigits(code), 2, code);
  }
  assert.equal(currencyDigits("UAH"), 2);
  assert.equal(currencyDigits("ZZZ"), 2);
  assert.equal(currencyDigits("constructor"), 2);
});
