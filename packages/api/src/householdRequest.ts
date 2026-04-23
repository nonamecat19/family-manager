import { Weekday } from "@fm/sdk/finance/v1/finance_pb";

export interface BootstrapHouseholdInput {
  baseCurrencyCode: string;
  timezone: string;
  seedDefaultTaxonomy?: boolean;
  weekStartsOn?: Weekday;
  locale?: string;
}

export function bootstrapHouseholdRequest(input: BootstrapHouseholdInput) {
  return {
    baseCurrencyCode: input.baseCurrencyCode,
    timezone: input.timezone,
    seedDefaultTaxonomy: input.seedDefaultTaxonomy ?? true,
    weekStartsOn: input.weekStartsOn ?? Weekday.MONDAY,
    locale: input.locale ?? "",
  };
}
