import assert from "node:assert/strict";
import { test } from "node:test";
import { create } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { CaptureQueueStore, QueuedNotification } from "@fm/api/capture";
import {
  CaptureSettingsSchema,
  CapturedNotificationSchema,
  SubmitItemResultSchema,
  SubmitNotificationsResponseSchema,
  SubmitRejectReason,
  SubmitResult,
} from "@fm/sdk/capture/v1/capture_pb";
import type { Client } from "@connectrpc/connect";
import { CaptureService } from "@fm/sdk/capture/v1/capture_pb";

import { flushNativeCaptureQueue, type CaptureQueueFlow } from "./uploader.ts";

const fixture = {
  key: "fixture-notification-key",
  packageName: "ua.privatbank.ap24",
  title: "Fixture bank notification title",
  text: "Fixture private amount 1234.56 UAH",
  postedAt: 1_791_695_040_000,
};

async function runCase(outcome: "success" | "retry" | "failure", subject = "fixture-user") {
  const output: string[] = [];
  const outputConsole = Reflect.get(globalThis, "console") as Console;
  const original = {
    log: outputConsole.log,
    warn: outputConsole.warn,
    error: outputConsole.error,
  };
  Reflect.set(outputConsole, "log", (...args: unknown[]) => output.push(args.join(" ")));
  Reflect.set(outputConsole, "warn", (...args: unknown[]) => output.push(args.join(" ")));
  Reflect.set(outputConsole, "error", (...args: unknown[]) => output.push(args.join(" ")));
  const acknowledged: string[][] = [];
  const drained: number[] = [];
  const validatedTokens: string[] = [];
  const clientTokens: string[] = [];
  const queued: Array<{ notificationKey: string; packageName: string; title: string; text: string }> = [];
  const queueFlow: CaptureQueueFlow = {
    createCaptureQueueStore: () => {
      return {
        hydrate: async () => {},
        enqueue: async (_owner: string, item: QueuedNotification) => {
          queued.push(item.notification);
        },
      } as unknown as CaptureQueueStore;
    },
    flushCaptureQueue: async (_store, _owner, captureClient) => {
      try {
        await captureClient.submitNotifications({
          notifications: queued.map((notification) =>
            create(CapturedNotificationSchema, {
              deviceId: "fixture-device",
              notificationKey: notification.notificationKey,
              packageName: notification.packageName,
              title: notification.title,
              text: notification.text,
              postedAt: timestampFromDate(new Date(fixture.postedAt)),
            }),
          ),
        });
      } catch {
        return;
      }
    },
  };
  const client = {
    getCaptureSettings: async () => ({
      settings: create(CaptureSettingsSchema, { enabled: true, allowedPackages: [fixture.packageName] }),
    }),
    submitNotifications: async ({ notifications }: { notifications: Array<{ notificationKey: string }> }) => {
      if (outcome === "retry") throw new Error("offline");
      return create(SubmitNotificationsResponseSchema, {
        results: notifications.map((notification) =>
          create(SubmitItemResultSchema, {
            notificationKey: notification.notificationKey,
            result: outcome === "success" ? SubmitResult.ACCEPTED : SubmitResult.REJECTED,
            rejectReason: outcome === "failure" ? SubmitRejectReason.INVALID : SubmitRejectReason.UNSPECIFIED,
          }),
        ),
      });
    },
  } as unknown as Client<typeof CaptureService>;

  try {
    await flushNativeCaptureQueue({
      nativeQueue: {
        drainNotificationQueue: async () => {
          drained.push(1);
          return [fixture];
        },
        acknowledgeNotifications: async (keys) => {
          acknowledged.push(keys);
        },
      },
      ownerId: "fixture-user",
      deviceId: "fixture-device",
      getAccessToken: async () => "fixture-token",
      getTokenSubject: (token) => {
        validatedTokens.push(token);
        return subject;
      },
      createCaptureClient: (token) => {
        clientTokens.push(token);
        return client;
      },
    }, queueFlow);
  } finally {
    Reflect.set(outputConsole, "log", original.log);
    Reflect.set(outputConsole, "warn", original.warn);
    Reflect.set(outputConsole, "error", original.error);
  }
  return { output: output.join("\n"), acknowledged, drained, validatedTokens, clientTokens };
}

test("headless upload never writes notification contents to console output", async () => {
  for (const outcome of ["success", "retry", "failure"] as const) {
    const result = await runCase(outcome);
    assert.equal(result.output.includes(fixture.title), false, `${outcome} logged the title`);
    assert.equal(result.output.includes(fixture.text), false, `${outcome} logged the text`);
    assert.equal(result.output.includes("1234.56"), false, `${outcome} logged a parsed amount`);
  }
});

test("headless upload acknowledges accepted notifications through the client", async () => {
  assert.deepEqual((await runCase("success")).acknowledged, [[fixture.key]]);
  assert.deepEqual((await runCase("retry")).acknowledged, []);
  assert.deepEqual((await runCase("failure")).acknowledged, []);
});

test("headless upload acknowledges the notifications the queue dropped as permanently refused", async () => {
  const native = ["accepted-key", "refused-key", "invalid-key", "retry-key"].map((key) => ({ ...fixture, key }));
  const acknowledged: string[][] = [];
  const client = {
    getCaptureSettings: async () => ({
      settings: create(CaptureSettingsSchema, { enabled: true, allowedPackages: [fixture.packageName] }),
    }),
    submitNotifications: async ({ notifications }: { notifications: Array<{ notificationKey: string }> }) =>
      create(SubmitNotificationsResponseSchema, {
        results: notifications.map((item) =>
          create(SubmitItemResultSchema, { notificationKey: item.notificationKey, result: SubmitResult.ACCEPTED }),
        ),
      }),
  } as unknown as Client<typeof CaptureService>;
  const queueFlow: CaptureQueueFlow = {
    createCaptureQueueStore: () => ({ hydrate: async () => {}, enqueue: async () => {} }) as unknown as CaptureQueueStore,
    flushCaptureQueue: async (_store, _owner, captureClient) => {
      await captureClient.submitNotifications({
        notifications: [create(CapturedNotificationSchema, { notificationKey: "accepted-key" })],
      });
      return { dropped: 3, droppedIds: ["refused-key", "invalid-key", "not-native-key"] };
    },
  };

  await flushNativeCaptureQueue({
    nativeQueue: {
      drainNotificationQueue: async () => native,
      acknowledgeNotifications: async (keys) => {
        acknowledged.push(keys);
      },
    },
    ownerId: "fixture-user",
    deviceId: "fixture-device",
    getAccessToken: async () => "fixture-token",
    getTokenSubject: () => "fixture-user",
    createCaptureClient: () => client,
  }, queueFlow);

  assert.deepEqual(acknowledged, [["accepted-key", "refused-key", "invalid-key"]]);
});

test("headless upload binds the RPC client to the token whose subject was validated", async () => {
  const result = await runCase("success");
  assert.deepEqual(result.validatedTokens, ["fixture-token"]);
  assert.deepEqual(result.clientTokens, ["fixture-token"]);
});

test("headless upload leaves the queue untouched when the token subject changed", async () => {
  const result = await runCase("success", "different-user");
  assert.deepEqual(result.drained, []);
  assert.deepEqual(result.clientTokens, []);
  assert.deepEqual(result.acknowledged, []);
});
