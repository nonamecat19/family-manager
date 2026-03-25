import assert from "node:assert/strict";
import { test } from "node:test";

import type { Money, Suggestion } from "@fm/sdk/capture/v1/capture_pb";
import type { Account } from "@fm/sdk/finance/v1/finance_pb";

import { duplicateHint, prefillFallback } from "./captureUtils.ts";

function suggestion(occurredAt?: string, amountMinor = 1250n, currencyCode = "UAH") {
  return {
    amount: { amountMinor, currencyCode },
    ...(occurredAt
      ? {
          occurredAt: {
            seconds: BigInt(Math.floor(new Date(occurredAt).getTime() / 1000)),
            nanos: 0,
          },
        }
      : {}),
  } as Suggestion;
}

function transaction(
  occurredAt: string,
  amountMinor = 1250n,
  currencyCode = "UAH",
): { amount: Money; occurredAt: Date } {
  return {
    amount: { amountMinor, currencyCode } as Money,
    occurredAt: new Date(occurredAt),
  };
}

test("duplicateHint defaults to UTC and compares matching amount and currency", () => {
  const item = suggestion("2026-12-31T23:30:00.000Z");

  assert.equal(duplicateHint([transaction("2027-01-01T00:15:00.000Z")], item), true);
  assert.equal(duplicateHint([transaction("2027-01-01T00:15:00.000Z", 1251n)], item), false);
  assert.equal(duplicateHint([transaction("2027-01-01T00:15:00.000Z", 1250n, "USD")], item), false);
});

test("duplicateHint accepts either adjacent UTC calendar day but rejects two days away", () => {
  const item = suggestion("2026-06-15T12:00:00.000Z");

  assert.equal(duplicateHint([transaction("2026-06-14T23:59:59.000Z")], item), true);
  assert.equal(duplicateHint([transaction("2026-06-16T00:00:00.000Z")], item), true);
  assert.equal(duplicateHint([transaction("2026-06-13T23:59:59.000Z")], item), false);
  assert.equal(duplicateHint([transaction("2026-06-17T00:00:00.000Z")], item), false);
});

test("duplicateHint compares local calendar days across the New York DST transition", () => {
  const item = suggestion("2026-03-08T05:30:00.000Z");

  assert.equal(
    duplicateHint([transaction("2026-03-09T04:30:00.000Z")], item, "America/New_York"),
    true,
  );
  assert.equal(
    duplicateHint([transaction("2026-03-10T04:00:00.000Z")], item, "America/New_York"),
    false,
  );
});

test("duplicateHint returns false when the suggestion has no amount or timestamp", () => {
  const noAmount = {} as Suggestion;
  const noTimestamp = suggestion() as Suggestion;

  assert.equal(duplicateHint([transaction("2026-06-15T12:00:00.000Z")], noAmount), false);
  assert.equal(duplicateHint([transaction("2026-06-15T12:00:00.000Z")], noTimestamp), false);
});

test("prefillFallback returns the only account matching the suggestion currency", () => {
  const item = suggestion("2026-06-15T12:00:00.000Z");
  const account = { id: "uah", currencyCode: "UAH" } as Account;
  const otherCurrency = { id: "usd", currencyCode: "USD" } as Account;

  assert.equal(prefillFallback(item, [otherCurrency, account]), account);
});

test("prefillFallback returns null for zero or multiple currency matches or no amount", () => {
  const item = suggestion("2026-06-15T12:00:00.000Z");
  const account = { id: "uah", currencyCode: "UAH" } as Account;
  const otherAccount = { id: "uah-2", currencyCode: "UAH" } as Account;
  const noAmount = {} as Suggestion;

  assert.equal(prefillFallback(item, []), null);
  assert.equal(prefillFallback(item, [account, otherAccount]), null);
  assert.equal(prefillFallback(noAmount, [account]), null);
});
