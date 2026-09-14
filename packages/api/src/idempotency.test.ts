import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError, createClient, createRouterTransport } from "@connectrpc/connect";
import { FinanceService } from "@fm/sdk/finance/v1/finance_pb";

import { AMBIGUOUS_KEY_TTL_MS, idempotencyInterceptor } from "./idempotency.ts";

function harness() {
  const keys: string[] = [];
  const failures: (Code | undefined)[] = [];
  let clock = 1_000;
  const record = (key: string) => {
    keys.push(key);
    const failure = failures.shift();
    if (failure !== undefined) throw new ConnectError("failed", failure);
    return {};
  };
  const transport = createRouterTransport(
    ({ service }) => {
      service(FinanceService, {
        archiveAccount: (request) => record(request.idempotencyKey),
        deleteTransaction: (request) => record(request.idempotencyKey),
      });
    },
    { transport: { interceptors: [idempotencyInterceptor(() => clock)] } },
  );
  return {
    keys,
    failures,
    advance: (ms: number) => {
      clock += ms;
    },
    finance: createClient(FinanceService, transport),
  };
}

test("a retry after an ambiguous failure reuses the key until it succeeds", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.DeadlineExceeded, Code.Unavailable);

  await assert.rejects(finance.deleteTransaction({ transactionId: "a" }));
  await assert.rejects(finance.deleteTransaction({ transactionId: "a" }));
  await finance.deleteTransaction({ transactionId: "a" });
  await finance.deleteTransaction({ transactionId: "a" });

  assert.notEqual(keys[0], "");
  assert.equal(keys[1], keys[0]);
  assert.equal(keys[2], keys[0]);
  assert.notEqual(keys[3], keys[0]);
});

test("a different payload, a rejected command and a stale failure get a new key", async () => {
  const { finance, keys, failures, advance } = harness();
  failures.push(Code.Unavailable, undefined, Code.InvalidArgument);

  await assert.rejects(finance.deleteTransaction({ transactionId: "a" }));
  await finance.deleteTransaction({ transactionId: "b" });
  await assert.rejects(finance.deleteTransaction({ transactionId: "c" }));
  await finance.deleteTransaction({ transactionId: "c" });
  advance(AMBIGUOUS_KEY_TTL_MS);
  await finance.deleteTransaction({ transactionId: "a" });

  assert.equal(new Set(keys).size, keys.length);
});

test("concurrent identical intents stay separate and a caller key is preserved", async () => {
  const { finance, keys } = harness();

  await Promise.all([
    finance.deleteTransaction({ transactionId: "a" }),
    finance.deleteTransaction({ transactionId: "a" }),
  ]);
  await finance.deleteTransaction({ transactionId: "a", idempotencyKey: "mine" });

  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[2], "mine");
});

test("a later change of the same state setter discards the unresolved key", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.DeadlineExceeded);

  await assert.rejects(finance.archiveAccount({ accountId: "a", archived: true }));
  await finance.archiveAccount({ accountId: "a", archived: false });
  await finance.archiveAccount({ accountId: "a", archived: true });

  assert.notEqual(keys[2], keys[0]);
});
