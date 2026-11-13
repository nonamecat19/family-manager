import type { Money as WireMoney } from "@fm/sdk/finance/v1/finance_pb";

import { money, type Money } from "./money.ts";

export type { WireMoney };

export function fromWire(m: WireMoney | undefined, fallbackCurrency = "EUR"): Money {
  if (!m) return money(0, fallbackCurrency);
  return money(Number(m.amountMinor), m.currencyCode || fallbackCurrency);
}
