import { Code, ConnectError, type Client } from "@connectrpc/connect";
import { CaptureService } from "@fm/sdk/capture/v1/capture_pb";
import { SubmitResult, SubmitRejectReason } from "@fm/sdk/capture/v1/capture_pb";
import type { CapturedNotification, CaptureSettings } from "@fm/sdk/capture/v1/capture_pb";
import { File, Paths } from "expo-file-system";
import NetInfo from "@react-native-community/netinfo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface QueuedNotification {
  clientId: string;
  notification: CapturedNotification;
  capturedAt: number;
  rejection?: QueueRejection;
  attempts: number;
}

export interface QueueRejection {
  reason: SubmitRejectReason;
  message: string;
  at: number;
}

export interface QueueStorage {
  read: (ownerId: string) => Promise<string | null>;
  write: (ownerId: string, contents: string) => Promise<void>;
}

interface QueueFile {
  version: number;
  ownerId: string;
  items: QueuedNotification[];
}

const QUEUE_FILE_VERSION = 1;
const MAX_BATCH_SIZE = 50;
const BASE_RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 60000;
const MAX_RETRIES = 5;

export class QueueOwnerError extends Error {
  constructor(expected: string, actual: string | null) {
    super(`capture queue is owned by ${actual ?? "nobody"}, not ${expected}`);
    this.name = "QueueOwnerError";
  }
}

export interface CaptureQueueStore {
  snapshot: () => QueuedNotification[];
  owner: () => string | null;
  subscribe: (listener: (next: QueuedNotification[]) => void) => () => void;
  hydrate: (ownerId: string) => Promise<void>;
  reset: () => Promise<void>;
  enqueue: (ownerId: string, item: QueuedNotification) => Promise<void>;
  dequeue: (ownerId: string, clientId: string) => Promise<void>;
  reject: (ownerId: string, clientId: string, rejection: QueueRejection) => Promise<void>;
  updateAttempts: (ownerId: string, clientId: string, attempts: number) => Promise<void>;
  clearRejected: (ownerId: string) => Promise<void>;
}

export function createCaptureQueueStore(
  storage: QueueStorage,
  allowedPackages: string[],
): CaptureQueueStore {
  let items: QueuedNotification[] = [];
  let owner: string | null = null;
  let hydration: Promise<void> | null = null;
  let generation = 0;
  let tail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(next: QueuedNotification[]) => void>();

  function publish(next: QueuedNotification[]) {
    items = next;
    for (const listener of listeners) listener(items);
  }

  function requireOwner(ownerId: string) {
    if (owner !== ownerId) throw new QueueOwnerError(ownerId, owner);
  }

  function isAllowed(pkg: string): boolean {
    return allowedPackages.includes(pkg);
  }

  function filterAllowed(items: QueuedNotification[]): QueuedNotification[] {
    return items.filter((item) => isAllowed(item.notification.packageName));
  }

  async function persist(ownerId: string, next: QueuedNotification[]): Promise<void> {
    requireOwner(ownerId);
    const file: QueueFile = { version: QUEUE_FILE_VERSION, ownerId, items: filterAllowed(next) };
    await storage.write(ownerId, JSON.stringify(file));
    if (owner !== ownerId) return;
    publish(next);
  }

  async function load(ownerId: string, forGeneration: number): Promise<void> {
    try {
      const contents = await storage.read(ownerId);
      if (forGeneration !== generation) return;
      if (contents === null) return;
      const parsed: unknown = JSON.parse(contents);
      const file = asQueueFile(parsed);
      if (!file) return;
      if (file.ownerId !== ownerId) return;
      publish(file.items);
    } catch {
      // ignore read/parse errors, queue will start fresh
    }
  }

  function hydrate(ownerId: string): Promise<void> {
    if (owner === ownerId && hydration) return hydration;
    owner = ownerId;
    generation += 1;
    publish([]);
    hydration = load(ownerId, generation);
    return hydration;
  }

  function serialise<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work, work);
    tail = run.then(() => undefined, () => undefined);
    return run;
  }

  function mutate(ownerId: string, next: (current: QueuedNotification[]) => QueuedNotification[]): Promise<void> {
    return serialise(async () => {
      requireOwner(ownerId);
      await hydrate(ownerId);
      requireOwner(ownerId);
      await persist(ownerId, next(items));
    });
  }

  return {
    snapshot: () => items,
    owner: () => owner,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hydrate,
    reset: () =>
      serialise(async () => {
        owner = null;
        hydration = null;
        generation += 1;
        publish([]);
      }),
    enqueue: (ownerId, item) =>
      mutate(ownerId, (current) => [...current, item]),
    dequeue: (ownerId, clientId) =>
      mutate(ownerId, (current) => current.filter((item) => item.clientId !== clientId)),
    reject: (ownerId, clientId, rejection) =>
      mutate(ownerId, (current) =>
        current.map((item) => (item.clientId === clientId ? { ...item, rejection } : item)),
      ),
    updateAttempts: (ownerId, clientId, attempts) =>
      mutate(ownerId, (current) =>
        current.map((item) => (item.clientId === clientId ? { ...item, attempts } : item)),
      ),
    clearRejected: (ownerId) =>
      mutate(ownerId, (current) => current.filter((item) => !item.rejection)),
  };
}

function asQueueFile(value: unknown): QueueFile | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<QueueFile>;
  if (candidate.version !== QUEUE_FILE_VERSION) return null;
  if (typeof candidate.ownerId !== "string" || candidate.ownerId === "") return null;
  if (!Array.isArray(candidate.items)) return null;
  return {
    version: QUEUE_FILE_VERSION,
    ownerId: candidate.ownerId,
    items: candidate.items.filter(isQueuedNotification),
  };
}

function isQueuedNotification(value: unknown): value is QueuedNotification {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<QueuedNotification>;
  return (
    typeof candidate.clientId === "string" &&
    typeof candidate.capturedAt === "number" &&
    typeof candidate.attempts === "number" &&
    typeof candidate.notification === "object" &&
    candidate.notification !== null &&
    typeof (candidate.notification as CapturedNotification).packageName === "string"
  );
}

export function createFileStorage(): QueueStorage {
  function handle(ownerId: string): File | null {
    try {
      return new File(Paths.document, `capture-queue-${ownerId}.json`);
    } catch {
      return null;
    }
  }
  return {
    read: async (ownerId) => {
      const file = handle(ownerId);
      if (!file || !file.exists) return null;
      return await file.text();
    },
    write: async (ownerId, contents) => {
      const file = handle(ownerId);
      if (!file) return;
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      file.write(contents);
    },
  };
}

export interface CaptureQueue {
  queued: QueuedNotification[];
  pending: QueuedNotification[];
  rejected: QueuedNotification[];
  online: boolean;
  syncing: boolean;
  ownerId: string | null;
  capture: (notification: CapturedNotification) => Promise<void>;
  flush: () => Promise<void>;
  clearRejected: () => Promise<void>;
}

export function useCaptureQueue(
  captureClient: Client<typeof CaptureService>,
  getSettings: () => Promise<CaptureSettings>,
  _getAccessToken: () => Promise<string | null>,
): CaptureQueue {
  const [queued, setQueued] = useState<QueuedNotification[]>([]);
  const [online, setOnline] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [allowedPackages, setAllowedPackages] = useState<string[]>([]);
  const storeRef = useRef<CaptureQueueStore | null>(null);
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const retryAfterRef = useRef(0);

  useEffect(() => {
    const storage = createFileStorage();
    storeRef.current = createCaptureQueueStore(storage, allowedPackages);
    setQueued(storeRef.current.snapshot());
    setOwnerId(storeRef.current.owner());
  }, [allowedPackages]);

  useEffect(() => {
    if (!storeRef.current) return;
    const unsub = storeRef.current.subscribe(setQueued);
    return unsub;
  }, []);

  useEffect(() => {
    return NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false);
    });
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const settings = await getSettings();
        setAllowedPackages(settings.allowedPackages ?? []);
      } catch {
        // ignore settings fetch errors
      }
    })();
  }, [getSettings]);

  const flush = useCallback(async () => {
    const store = storeRef.current;
    const owner = ownerId;
    if (!store || !owner) return;
    if (syncing || Date.now() < retryAfterRef.current) return;
    setSyncing(true);
    try {
      await store.hydrate(owner);
      if (store.owner() !== owner) return;
      const pending = store.snapshot().filter((item) => !item.rejection);
      if (pending.length === 0) return;

      for (let i = 0; i < pending.length; i += MAX_BATCH_SIZE) {
        const batch = pending.slice(i, i + MAX_BATCH_SIZE);
        try {
          const response = await captureClient.submitNotifications({
            notifications: batch.map((item) => item.notification),
          });
          for (let j = 0; j < batch.length; j++) {
            const item = batch[j]!;
            const result = response.results[j];
            if (!result) continue;
            switch (result.result) {
              case SubmitResult.ACCEPTED:
              case SubmitResult.DUPLICATE:
                await store.dequeue(owner, item.clientId);
                break;
              case SubmitResult.REJECTED:
                if (result.rejectReason === SubmitRejectReason.NOT_ALLOWED || result.rejectReason === SubmitRejectReason.INVALID) {
                  await store.reject(owner, item.clientId, {
                    reason: result.rejectReason,
                    message: `Rejected: ${SubmitRejectReason[result.rejectReason]}`,
                    at: Date.now(),
                  });
                } else if (result.rejectReason === SubmitRejectReason.DISABLED) {
                  await store.updateAttempts(owner, item.clientId, item.attempts + 1);
                }
                break;
              default:
                await store.updateAttempts(owner, item.clientId, item.attempts + 1);
            }
          }
        } catch (error) {
          if (error instanceof ConnectError) {
            switch (error.code) {
              case Code.PermissionDenied:
              case Code.NotFound:
              case Code.InvalidArgument:
              case Code.FailedPrecondition:
                for (const item of batch) {
                  await store.reject(owner, item.clientId, {
                    reason: SubmitRejectReason.INVALID,
                    message: `Error: ${error.rawMessage}`,
                    at: Date.now(),
                  });
                }
                break;
              default: {
                for (const batchItem of batch) {
                  await store.updateAttempts(owner, batchItem.clientId, batchItem.attempts + 1);
                }
                const firstPending = pending[0];
                const delay = Math.min(BASE_RETRY_DELAY_MS * 2 ** Math.min(firstPending?.attempts ?? 0, MAX_RETRIES), MAX_RETRY_DELAY_MS);
                retryAfterRef.current = Date.now() + delay;
                setTimeout(() => void flush(), delay);
              }
            }
          }
        }
      }
    } catch {
      // ignore flush errors, retry will be scheduled
    } finally {
      setSyncing(false);
    }
  }, [captureClient, ownerId, syncing]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    if (online && ownerId && queued.some((item) => !item.rejection)) {
      void flush();
    }
  }, [online, ownerId, queued, flush]);

  const capture = useCallback(
    async (notification: CapturedNotification) => {
      const store = storeRef.current;
      const owner = ownerId;
      if (!store || !owner) throw new QueueOwnerError("the signed-in user", null);
      if (!allowedPackages.includes(notification.packageName)) return;
      await store.hydrate(owner);
      const clientId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      await store.enqueue(owner, { clientId, notification, capturedAt: Date.now(), attempts: 0 });
      if (online) await flush();
    },
    [ownerId, allowedPackages, online, flush],
  );

  const clearRejected = useCallback(async () => {
    const store = storeRef.current;
    const owner = ownerId;
    if (!store || !owner) return;
    await store.clearRejected(owner);
  }, [ownerId]);

  const pending = useMemo(() => queued.filter((item) => !item.rejection), [queued]);
  const rejected = useMemo(() => queued.filter((item) => item.rejection), [queued]);

  return { queued, pending, rejected, online, syncing, ownerId, capture, flush, clearRejected };
}

export type { CapturedNotification, SubmitItemResult, SubmitResult, SubmitRejectReason, CaptureSettings } from "@fm/sdk/capture/v1/capture_pb";