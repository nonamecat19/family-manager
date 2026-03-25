import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient } from "@tanstack/react-query";

import { queryCacheScope, queryClientForScope, retireQueryClient } from "./providerCache.ts";

test("changing member scope replaces and retires the previous query client", () => {
  const initialScope = queryCacheScope(1, "family-a", "member-a");
  const nextScope = queryCacheScope(1, "family-a", "member-b");
  const previousClient = new QueryClient();
  let cancelled = false;
  let cleared = false;
  previousClient.cancelQueries = async () => {
    cancelled = true;
  };
  previousClient.clear = () => {
    cleared = true;
  };

  const createClient = () => new QueryClient();
  assert.equal(
    queryClientForScope(initialScope, initialScope, previousClient, createClient),
    previousClient,
  );

  const nextClient = queryClientForScope(nextScope, initialScope, previousClient, createClient);
  assert.notEqual(nextClient, previousClient);
  retireQueryClient(previousClient, nextClient);

  assert.equal(cancelled, true);
  assert.equal(cleared, true);
});
