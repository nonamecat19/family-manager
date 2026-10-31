import assert from "node:assert/strict";
import { create } from "@bufbuild/protobuf";
import { test } from "node:test";

import {
  CapturedNotificationSchema,
  SubmitItemResultSchema,
  SubmitNotificationsResponseSchema,
  SubmitRejectReason,
  SubmitResult,
} from "@fm/sdk/capture/v1/capture_pb";
import type { CapturedNotification } from "@fm/sdk/capture/v1/capture_pb";

import { getBankParser } from "./captureBanks.ts";
import { createCaptureQueueStore, flushCaptureQueue, type QueueStorage, type QueuedNotification } from "./captureQueue.ts";

const fixtureText = "Fixture notification: private coffee shop purchase 42.17 UAH card 1234";

function notification(index: number, packageName = "ua.privatbank.ap24"): CapturedNotification {
  return create(CapturedNotificationSchema, {
    deviceId: "device",
    notificationKey: `key-${index}`,
    packageName,
    title: "fixture title",
    text: fixtureText,
  });
}

function queued(index: number, packageName?: string): QueuedNotification {
  return {
    clientId: `client-${index}`,
    notification: notification(index, packageName),
    capturedAt: 1,
    attempts: 0,
  };
}

function memoryStorage(): QueueStorage {
  const files = new Map<string, string>();
  return {
    read: async (ownerId) => files.get(ownerId) ?? null,
    write: async (ownerId, contents) => {
      files.set(ownerId, contents);
    },
  };
}

function captureConsole(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const output = globalThis.console;
  const original = { log: output.log, warn: output.warn, error: output.error };
  output.log = (...values: unknown[]) => lines.push(values.join(" "));
  output.warn = (...values: unknown[]) => lines.push(values.join(" "));
  output.error = (...values: unknown[]) => lines.push(values.join(" "));
  return {
    lines,
    restore: () => {
      output.log = original.log;
      output.warn = original.warn;
      output.error = original.error;
    },
  };
}

test("bank parser registry includes supported package IDs and marks unverified candidates", () => {
  assert.equal(getBankParser("com.ftband.mono")?.verified, true);
  assert.equal(getBankParser("ua.privatbank.ap24")?.verified, true);
  assert.equal(getBankParser("ua.com.pumb.mobile")?.verified, false);
  assert.equal(getBankParser("ua.alfabank.mobile.android")?.verified, false);
  assert.equal(getBankParser("com.abank.mobile")?.verified, false);
  assert.equal(getBankParser("com.raiffeisenbank.mobile")?.verified, false);
});

test("filters disallowed packages from enqueue and hydrated storage", async () => {
  const storage = memoryStorage();
  const initial = createCaptureQueueStore(storage, ["ua.privatbank.ap24"]);
  await initial.hydrate("member");
  await initial.enqueue("member", queued(1));
  await initial.enqueue("member", queued(2, "unknown.bank"));
  assert.deepEqual(initial.snapshot().map((item) => item.clientId), ["client-1"]);

  const hydrated = createCaptureQueueStore(storage, ["ua.privatbank.ap24"]);
  await hydrated.hydrate("member");
  assert.deepEqual(hydrated.snapshot().map((item) => item.clientId), ["client-1"]);
});

test("batches at fifty and removes only accepted, duplicate, not allowed, or invalid results", async () => {
  const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
  await store.hydrate("member");
  for (let index = 0; index < 51; index++) await store.enqueue("member", queued(index));

  const batchSizes: number[] = [];
  const client = {
    submitNotifications: async ({ notifications }: { notifications: CapturedNotification[] }) => {
      batchSizes.push(notifications.length);
      return {
        results: notifications.map((item) => create(SubmitItemResultSchema, {
          notificationKey: item.notificationKey,
          result: item.notificationKey === "key-0" ? SubmitResult.ACCEPTED
              : item.notificationKey === "key-1" ? SubmitResult.DUPLICATE
              : SubmitResult.REJECTED,
          rejectReason: item.notificationKey === "key-2" ? SubmitRejectReason.NOT_ALLOWED
            : item.notificationKey === "key-3" ? SubmitRejectReason.INVALID : SubmitRejectReason.DISABLED,
        })).reverse(),
      };
    },
  } as never;

  await flushCaptureQueue(store, "member", client, () => undefined);
  assert.deepEqual(batchSizes, [50, 1]);
  assert.deepEqual(store.snapshot().map((item) => item.clientId), Array.from({ length: 47 }, (_, index) => `client-${index + 4}`));
});

test("retains every item after a failed upload and schedules capped exponential retry without logging fixture data", async () => {
  const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
  await store.hydrate("member");
  await store.enqueue("member", queued(1));
  const client = { submitNotifications: async () => { throw new Error(fixtureText); } } as never;
  const scheduled: number[] = [];
  const captured = captureConsole();
  try {
    await flushCaptureQueue(store, "member", client, (delay) => scheduled.push(delay));
    assert.equal(store.snapshot().length, 1);
    assert.equal(store.snapshot()[0]?.attempts, 1);
    assert.deepEqual(scheduled, [2000]);
    assert.equal(captured.lines.join(" ").includes(fixtureText), false);
  } finally {
    captured.restore();
  }
});

test("retains and retries an item when the server omits its result", async () => {
  const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
  await store.hydrate("member");
  await store.enqueue("member", queued(1));
  const client = {
    submitNotifications: async () => create(SubmitNotificationsResponseSchema),
  } as never;
  const scheduled: number[] = [];

  await flushCaptureQueue(store, "member", client, (delay) => scheduled.push(delay));
  assert.equal(store.snapshot().length, 1);
  assert.equal(store.snapshot()[0]?.attempts, 1);
  assert.deepEqual(scheduled, [2000]);
});

test("retries and retains an item with an unspecified result", async () => {
  const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
  await store.hydrate("member");
  await store.enqueue("member", queued(1));
  const client = {
    submitNotifications: async () => create(SubmitNotificationsResponseSchema, {
      results: [create(SubmitItemResultSchema, {
        notificationKey: "key-1",
        result: SubmitResult.UNSPECIFIED,
      })],
    }),
  } as never;
  const scheduled: number[] = [];

  await flushCaptureQueue(store, "member", client, (delay) => scheduled.push(delay));
  assert.equal(store.snapshot().length, 1);
  assert.equal(store.snapshot()[0]?.attempts, 1);
  assert.deepEqual(scheduled, [2000]);
});

test("caps retry delay and retains disabled results without exposing fixture text in console output", async () => {
  const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
  await store.hydrate("member");
  const item = { ...queued(1), attempts: 9 };
  await store.enqueue("member", item);
  const client = {
    submitNotifications: async () => create(SubmitNotificationsResponseSchema, {
      results: [create(SubmitItemResultSchema, {
        notificationKey: "key-1",
        result: SubmitResult.REJECTED,
        rejectReason: SubmitRejectReason.DISABLED,
      })],
    }),
  } as never;
  const captured = captureConsole();
  try {
    await flushCaptureQueue(store, "member", client, () => undefined);
    assert.equal(store.snapshot().length, 1);
    assert.equal(store.snapshot()[0]?.rejection?.reason, SubmitRejectReason.DISABLED);
    assert.equal(captured.lines.join(" ").includes(fixtureText), false);
  } finally {
    captured.restore();
  }
});

test("caps network retry delay and never writes fixture text to console on success, retry, or failure", async () => {
  const outcomes: Array<"success" | "retry" | "failure"> = ["success", "retry", "failure"];
  for (const outcome of outcomes) {
    const store = createCaptureQueueStore(memoryStorage(), ["ua.privatbank.ap24"]);
    await store.hydrate("member");
    await store.enqueue("member", { ...queued(1), attempts: 9 });
    const client = outcome === "retry"
      ? { submitNotifications: async () => { throw new Error(fixtureText); } }
      : {
          submitNotifications: async () => create(SubmitNotificationsResponseSchema, {
          results: [create(SubmitItemResultSchema, {
              notificationKey: "key-1",
              result: outcome === "success" ? SubmitResult.ACCEPTED : SubmitResult.REJECTED,
              rejectReason: outcome === "failure" ? SubmitRejectReason.INVALID : SubmitRejectReason.UNSPECIFIED,
            })],
          }),
        };
    const delays: number[] = [];
    const captured = captureConsole();
    try {
      await flushCaptureQueue(store, "member", client as never, (delay) => delays.push(delay));
      assert.equal(captured.lines.join(" ").includes(fixtureText), false);
      if (outcome === "retry") assert.deepEqual(delays, [60000]);
      if (outcome === "success" || outcome === "failure") assert.equal(delays.length, 0);
    } finally {
      captured.restore();
    }
  }
});
