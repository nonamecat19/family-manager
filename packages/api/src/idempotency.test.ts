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
        createBudget: (request) => record(request.idempotencyKey),
        deleteTransaction: (request) => record(request.idempotencyKey),
        reorderCategoryGroups: (request) => record(request.idempotencyKey),
        setOverspendNotifications: (request) => record(request.idempotencyKey),
        upsertReminder: (request) => record(request.idempotencyKey),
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

test("a success on another entity keeps the unresolved key", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.DeadlineExceeded, undefined, Code.Unavailable, undefined, Code.Unavailable);

  await assert.rejects(finance.archiveAccount({ accountId: "a", archived: true }));
  await finance.archiveAccount({ accountId: "b", archived: true });
  await assert.rejects(finance.upsertReminder({ reminderId: "r1", title: "rent" }));
  await finance.upsertReminder({ reminderId: "r2", title: "gas" });
  await assert.rejects(finance.reorderCategoryGroups({ groupIdsInOrder: ["x", "y"] }));
  await finance.reorderCategoryGroups({ groupIdsInOrder: ["z", "w"] });
  await finance.archiveAccount({ accountId: "a", archived: true });
  await finance.upsertReminder({ reminderId: "r1", title: "rent" });
  await finance.reorderCategoryGroups({ groupIdsInOrder: ["x", "y"] });

  assert.deepEqual(keys.slice(6), [keys[0], keys[2], keys[4]]);
});

test("a later reorder or settings change of the same target discards the unresolved key", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.Unavailable, undefined, Code.Unavailable);

  await assert.rejects(finance.reorderCategoryGroups({ groupIdsInOrder: ["x", "y"] }));
  await finance.reorderCategoryGroups({ groupIdsInOrder: ["y", "x"] });
  await assert.rejects(finance.setOverspendNotifications({ enabled: true }));
  await finance.setOverspendNotifications({ enabled: false });
  await finance.reorderCategoryGroups({ groupIdsInOrder: ["x", "y"] });
  await finance.setOverspendNotifications({ enabled: true });

  assert.notEqual(keys[4], keys[0]);
  assert.notEqual(keys[5], keys[2]);
});

test("a create-style upsert never discards an unresolved key", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.DeadlineExceeded, Code.Unavailable);

  await assert.rejects(finance.upsertReminder({ title: "rent" }));
  await assert.rejects(finance.upsertReminder({ reminderId: "r1", title: "water" }));
  await finance.upsertReminder({ title: "gas" });
  await finance.upsertReminder({ reminderId: "r2", title: "power" });
  await finance.upsertReminder({ title: "rent" });
  await finance.upsertReminder({ reminderId: "r1", title: "water" });

  assert.deepEqual(keys.slice(4), [keys[0], keys[1]]);
});

test("a request whose first field is a oneof member still gets a key", async () => {
  const { finance, keys, failures } = harness();
  failures.push(Code.Unavailable);

  await assert.rejects(finance.createBudget({ target: { case: "groupId", value: "g1" } }));
  await finance.createBudget({ target: { case: "groupId", value: "g1" } });
  await finance.createBudget({ target: { case: "categoryId", value: "c1" } });
  await finance.createBudget({});

  assert.equal(keys.length, 4);
  assert.equal(keys[1], keys[0]);
  assert.equal(new Set(keys.slice(1)).size, 3);
});
