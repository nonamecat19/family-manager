import { create } from "@bufbuild/protobuf";
import { MoneySchema } from "@fm/sdk/finance/v1/finance_pb";

import type { Money } from "./money.ts";
import type { WireMoney } from "./moneyWire.ts";

export { fromWire, type WireMoney } from "./moneyWire.ts";

export function toWire(m: Money): WireMoney {
  return create(MoneySchema, {
    amountMinor: BigInt(Math.trunc(m.amountMinor)),
    currencyCode: m.currencyCode,
  });
}
