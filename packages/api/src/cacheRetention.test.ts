import assert from "node:assert/strict";
import { test } from "node:test";

import { InfiniteQueryObserver, QueryCache, QueryClient, QueryObserver } from "@tanstack/react-query";

import {
  applyQueryRetentionDefaults,
  installQueryCacheRetention,
  queryKeys,
  queryRetentionPolicy,
  sessionScopedKey,
} from "./queryKeys.ts";
import { queryCacheScope, queryClientForScope, retireQueryClient } from "./providerCache.ts";

function createClient() {
  const queryCache = new QueryCache();
  installQueryCacheRetention(queryCache);
  return new QueryClient({ queryCache, defaultOptions: { queries: { gcTime: 5 * 60_000 } } });
}

test("high-cardinality searches, filters, and paginated feeds retain bounded entries", () => {
  const client = createClient();
  const groups = [
    { key: (index: number) => queryKeys.noteSearch(`query-${index}`), max: 20 },
    { key: (index: number) => queryKeys.financeTransactionsList({ query: `${index}` }), max: 30 },
    { key: (index: number) => queryKeys.financeTransactionFeed({ accountIds: [`account-${index}`] }), max: 30 },
    { key: (index: number) => queryKeys.recipesList({ search: `recipe-${index}` }), max: 30 },
    { key: (index: number) => queryKeys.recipePagesList({ search: `recipe-${index}` }), max: 30 },
  ];

  for (const scope of [undefined, { sessionGeneration: 3, familyId: "family-a" }]) {
    for (const group of groups) {
      const scopedKey = (index: number) => {
        const key = group.key(index);
        return scope ? sessionScopedKey(key, scope.sessionGeneration, scope.familyId) : key;
      };
      for (let index = 0; index < 1_000; index += 1) client.setQueryData(scopedKey(index), index);
      const expectedKey = scopedKey(0);
      const offset = scope ? 4 : 0;
      const entries = client.getQueryCache().findAll({
        predicate: (query) =>
          query.queryKey[offset] === expectedKey[offset] &&
          query.queryKey[offset + 1] === expectedKey[offset + 1] &&
          query.queryKey[offset + 2] === expectedKey[offset + 2],
      });
      assert.ok(entries.length <= group.max, `retained ${entries.length} entries; max ${group.max}`);
    }
  }

  assert.equal(client.getQueryCache().getAll().length, 280);
  client.clear();
});

test("query defaults shorten retention for volatile and paginated domains", () => {
  assert.deepEqual(queryRetentionPolicy(["notes", "search", "groceries"]), {
    staleTime: 15_000,
    gcTime: 60_000,
    maxInactiveEntries: 20,
  });
  assert.deepEqual(queryRetentionPolicy(["finance", "transactions", "feed", { accountId: "a" }]), {
    staleTime: 15_000,
    gcTime: 60_000,
    maxInactiveEntries: 30,
    maxPages: 10,
  });
  assert.deepEqual(queryRetentionPolicy(["recipes", "listPages", { title: "soup" }]), {
    staleTime: 60_000,
    gcTime: 120_000,
    maxInactiveEntries: 30,
    maxPages: 10,
  });
  assert.equal(queryRetentionPolicy(["finance", "accounts", "list"]).gcTime, 5 * 60_000);
  assert.equal(
    queryRetentionPolicy(sessionScopedKey(queryKeys.financeTransactionFeed({ accountIds: ["checking"] }), 3, "family-a")).maxPages,
    10,
  );

  const client = createClient();
  const scopedFeedKey = sessionScopedKey(queryKeys.financeTransactionFeed({ accountIds: ["checking"] }), 3, "family-a");
  client.setQueryData(scopedFeedKey, []);
  const scopedFeedQuery = client.getQueryCache().find({ queryKey: scopedFeedKey });
  assert.equal(scopedFeedQuery?.options.gcTime, 60_000);
  assert.equal(scopedFeedQuery?.options.maxPages, 10);
  client.clear();
});

test("transaction and recipe feeds retain no more than ten pages", async () => {
  const client = createClient();
  applyQueryRetentionDefaults(client);
  const feeds = [
    queryKeys.recipePagesList({ search: "soup" }),
    queryKeys.financeTransactionFeed({ accountIds: ["checking"] }),
  ];

  for (const queryKey of feeds) {
    const observer = new InfiniteQueryObserver(client, {
      queryKey,
      queryFn: async ({ pageParam }) => pageParam,
      initialPageParam: 0,
      getNextPageParam: (lastPage) => lastPage + 1,
    });
    await observer.refetch();
    for (let index = 0; index < 14; index += 1) await observer.fetchNextPage();

    const data = client.getQueryData<{ pages: number[]; pageParams: number[] }>(queryKey);
    assert.equal(client.getQueryDefaults(queryKey).maxPages, 10);
    assert.equal(data?.pages.length, 10);
  }
  client.clear();
});

test("scope replacement clears old-session data and invalidation only refetches active matching feeds", async () => {
  const oldScope = queryCacheScope(1, "family-a", "member-a");
  const nextScope = queryCacheScope(2, "family-a", "member-b");
  const oldClient = createClient();
  oldClient.setQueryData(queryKeys.financeTransactionsList({ accountIds: ["private"] }), "member-a-data");
  const nextClient = queryClientForScope(nextScope, oldScope, oldClient, createClient);
  retireQueryClient(oldClient, nextClient);
  assert.equal(oldClient.getQueryCache().getAll().length, 0);
  assert.equal(nextClient.getQueryCache().getAll().length, 0);

  for (let index = 0; index < 100; index += 1) {
    nextClient.setQueryData(queryKeys.financeTransactionFeed({ accountIds: [`inactive-${index}`] }), []);
  }

  let feedFetches = 0;
  let accountFetches = 0;
  const feed = new QueryObserver(nextClient, {
    queryKey: queryKeys.financeTransactionFeed({ accountIds: ["active"] }),
    queryFn: async () => {
      feedFetches += 1;
      return [];
    },
  });
  const account = new QueryObserver(nextClient, {
    queryKey: queryKeys.financeAccountsList(),
    queryFn: async () => {
      accountFetches += 1;
      return [];
    },
  });
  const unsubscribeFeed = feed.subscribe(() => undefined);
  const unsubscribeAccount = account.subscribe(() => undefined);
  await Promise.all([feed.refetch(), account.refetch()]);
  feedFetches = 0;
  accountFetches = 0;

  await nextClient.invalidateQueries({ queryKey: ["finance", "transactions"] });
  assert.equal(feedFetches, 1);
  assert.equal(accountFetches, 0);
  assert.ok(nextClient.getQueryCache().findAll({ queryKey: queryKeys.financeTransactions }).length <= 30);
  unsubscribeFeed();
  unsubscribeAccount();
  nextClient.clear();
});
