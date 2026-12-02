import { create } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { Client } from "@connectrpc/connect";
import type { CaptureQueueStore, FlushOutcome, QueueStorage } from "@fm/api/capture";
import {
  CapturedNotificationSchema,
  CaptureService,
  SubmitResult,
  type CaptureSettings,
} from "@fm/sdk/capture/v1/capture_pb";
import type { QueuedNotification as NativeQueuedNotification } from "../../modules/notification-listener/index.ts";

export interface NativeCaptureQueue {
  drainNotificationQueue(limit?: number): Promise<NativeQueuedNotification[]>;
  acknowledgeNotifications(keys: string[]): Promise<void>;
}

export interface CaptureUploaderOptions {
  nativeQueue: NativeCaptureQueue;
  ownerId: string;
  deviceId: string;
  getAccessToken: () => Promise<string | null>;
  createCaptureClient: (token: string) => Promise<Client<typeof CaptureService>> | Client<typeof CaptureService>;
  getTokenSubject?: (token: string) => Promise<string | null> | string | null;
  scheduleRetry?: (delay: number) => void;
}

export interface CaptureQueueFlow {
  createCaptureQueueStore(storage: QueueStorage, allowedPackages: string[]): CaptureQueueStore;
  flushCaptureQueue(
    store: CaptureQueueStore,
    owner: string,
    captureClient: Client<typeof CaptureService>,
    scheduleRetry: (delay: number) => void,
  ): Promise<FlushOutcome | void>;
}

function createMemoryStorage(): QueueStorage {
  const contents = new Map<string, string>();
  return {
    read: async (ownerId) => contents.get(ownerId) ?? null,
    write: async (ownerId, value) => {
      contents.set(ownerId, value);
    },
  };
}

export async function flushNativeCaptureQueue(
  options: CaptureUploaderOptions,
  queueFlow?: CaptureQueueFlow,
): Promise<void> {
  const token = await options.getAccessToken();
  if (!token) return;
  const tokenSubject = options.getTokenSubject
    ? await options.getTokenSubject(token)
    : (await import("@fm/auth")).decodeAccessClaims(token)?.userId ?? null;
  if (tokenSubject !== options.ownerId) return;
  const captureClient = await options.createCaptureClient(token);

  const nativeSettings = await captureClient.getCaptureSettings({});
  const settings: CaptureSettings | undefined = nativeSettings.settings;
  if (!settings?.enabled || settings.allowedPackages.length === 0) return;

  const drained = await options.nativeQueue.drainNotificationQueue(100);
  if (drained.length === 0) return;

  const flow = queueFlow ?? (await import("@fm/api/capture"));
  const storage = createMemoryStorage();
  const store = flow.createCaptureQueueStore(storage, settings.allowedPackages);
  await store.hydrate(options.ownerId);
  const nativeKeys = new Set(drained.map((item) => item.key));
  for (const item of drained) {
    await store.enqueue(options.ownerId, {
      clientId: item.key,
      capturedAt: item.postedAt,
      attempts: 0,
      notification: create(CapturedNotificationSchema, {
        deviceId: options.deviceId,
        notificationKey: item.key,
        packageName: item.packageName,
        title: item.title,
        text: item.text,
        postedAt: timestampFromDate(new Date(item.postedAt)),
      }),
    });
  }

  const acknowledged = new Set<string>();
  const acknowledgedClient = new Proxy(captureClient, {
    get(target, property, receiver) {
      if (property !== "submitNotifications") return Reflect.get(target, property, receiver);
      return async (...args: Parameters<typeof target.submitNotifications>) => {
        const response = await target.submitNotifications(...args);
        for (const result of response.results) {
          if (result.result === SubmitResult.ACCEPTED || result.result === SubmitResult.DUPLICATE) {
            if (nativeKeys.has(result.notificationKey)) acknowledged.add(result.notificationKey);
          }
        }
        return response;
      };
    },
  });

  const outcome = await flow.flushCaptureQueue(store, options.ownerId, acknowledgedClient, options.scheduleRetry ?? (() => {}));
  for (const key of outcome?.droppedIds ?? []) {
    if (nativeKeys.has(key)) acknowledged.add(key);
  }
  if (acknowledged.size > 0) {
    await options.nativeQueue.acknowledgeNotifications([...acknowledged]);
  }
}
