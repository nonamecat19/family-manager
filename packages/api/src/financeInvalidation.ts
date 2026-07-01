import type { QueryClient } from "@tanstack/react-query";

import { queryKeys } from "./queryKeys.ts";

export function invalidateFinanceQueries(qc: QueryClient, keys: readonly (readonly unknown[])[]) {
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}

export function invalidateFinanceLedger(qc: QueryClient) {
  invalidateFinanceQueries(qc, [
    queryKeys.financeAccounts,
    queryKeys.financeTransactions,
    queryKeys.financeAnalytics,
    queryKeys.financeOverviewRoot,
  ]);
}

export function invalidateFinanceCategories(qc: QueryClient) {
  invalidateFinanceQueries(qc, [queryKeys.financeCategories, queryKeys.financeBudgets, queryKeys.financeAnalytics]);
}

export function invalidateFinanceBudgets(qc: QueryClient) {
  invalidateFinanceQueries(qc, [
    queryKeys.financeBudgets,
    queryKeys.financeCategories,
    queryKeys.financeAnalytics,
    queryKeys.financeOverviewRoot,
  ]);
}
