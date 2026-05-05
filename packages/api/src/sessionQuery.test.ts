import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { sessionQuery } from "./sessionQuery.ts";

async function calls(memberId: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let count = 0;
  const observer = new QueryObserver(
    qc,
    sessionQuery(["family", "detail"], async () => {
      count += 1;
      return { name: "The Testers" };
    }, memberId),
  );
  const unsubscribe = observer.subscribe(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 20));
  unsubscribe();
  qc.clear();
  return count;
}

test("a signed-out screen sends no GetFamily", async () => {
  assert.equal(await calls(""), 0);
});

test("a signed-in screen loads the family", async () => {
  assert.equal(await calls("user-1"), 1);
});
