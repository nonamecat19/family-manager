import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient } from "@tanstack/react-query";

import { invalidateFinanceBudgets } from "./financeInvalidation.ts";
import { queryKeys } from "./queryKeys.ts";

test("a budget change refreshes the category tree that shows each group's budget", () => {
  const qc = new QueryClient();
  const tree = queryKeys.financeCategoryTree({});
  const budgets = queryKeys.financeBudgetsList({});
  const settings = queryKeys.financeSettings();
  for (const key of [tree, budgets, settings]) qc.setQueryData(key, []);

  invalidateFinanceBudgets(qc);

  assert.equal(qc.getQueryState(tree)?.isInvalidated, true);
  assert.equal(qc.getQueryState(budgets)?.isInvalidated, true);
  assert.equal(qc.getQueryState(settings)?.isInvalidated, false);
});
