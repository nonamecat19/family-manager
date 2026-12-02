import { create, ScalarType } from "@bufbuild/protobuf";
import { TimestampSchema, type Timestamp } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type Client } from "@connectrpc/connect";
import { CapturedNotificationSchema, SubmitRejectReason, SubmitResult } from "@fm/sdk/capture/v1/capture_pb";
import type {
  CaptureService,
  CapturedNotification,
  CaptureSettings,
  SubmitNotificationsResponse,
} from "@fm/sdk/capture/v1/capture_pb";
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

function retryDelay(items: QueuedNotification[]): number {
  const attempts = items.reduce((max, item) => Math.max(max, item.attempts), 0);
  return Math.min(BASE_RETRY_DELAY_MS * 2 ** Math.min(attempts, MAX_RETRIES), MAX_RETRY_DELAY_MS);
}

const STRING_FIELDS = CapturedNotificationSchema.fields
  .filter((field) => field.fieldKind === "scalar" && field.scalar === ScalarType.STRING)
  .map((field) => field.localName);

export function withoutNUL(notification: CapturedNotification): CapturedNotification {
  const source = notification as unknown as Record<string, unknown>;
  const fields: Record<string, unknown> = Object.fromEntries(
    Object.entries(source).filter(([name]) => name !== "$typeName"),
  );
  for (const name of STRING_FIELDS) {
    const value = source[name];
    fields[name] = typeof value === "string" ? value.replaceAll("\u0000", "") : "";
  }
  fields.postedAt = timestampOf(source.postedAt);
  return create(CapturedNotificationSchema, fields);
}

function timestampOf(value: unknown): Timestamp | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { seconds, nanos } = value as { seconds?: unknown; nanos?: unknown };
  let whole: bigint;
  if (typeof seconds === "bigint") whole = seconds;
  else if (typeof seconds === "string" && /^-?\d+$/.test(seconds)) whole = BigInt(seconds);
  else if (typeof seconds === "number" && Number.isSafeInteger(seconds)) whole = BigInt(seconds);
  else return undefined;
  const fraction = typeof nanos === "number" && Number.isInteger(nanos) && nanos >= 0 && nanos < 1e9 ? nanos : 0;
  return create(TimestampSchema, { seconds: whole, nanos: fraction });
}

function encodeBigInt(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

function cleanItem(item: QueuedNotification): QueuedNotification {
  return { ...item, notification: withoutNUL(item.notification) };
}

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
    await storage.write(ownerId, JSON.stringify(file, encodeBigInt));
    if (owner !== ownerId) return;
    publish(file.items);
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
      publish(filterAllowed(file.items.map(cleanItem)));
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
      mutate(ownerId, (current) => [...current, cleanItem(item)]),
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

export interface CaptureQueue {
  queued: QueuedNotification[];
  pending: QueuedNotification[];
  rejected: QueuedNotification[];
  online: boolean;
  syncing: boolean;
  dropped: number;
  ownerId: string | null;
  capture: (notification: CapturedNotification) => Promise<void>;
  flush: () => Promise<void>;
  clearRejected: () => Promise<void>;
}

export async function flushCaptureQueue(
  store: CaptureQueueStore,
  owner: string,
  captureClient: Client<typeof CaptureService>,
  scheduleRetry: (delay: number) => void,
  now: () => number = Date.now,
): Promise<FlushOutcome> {
  const outcome: FlushOutcome = { dropped: 0, droppedIds: [] };
  await store.hydrate(owner);
  if (store.owner() !== owner) return outcome;
  const pending = store.snapshot().filter((item) => !item.rejection);
  for (let offset = 0; offset < pending.length; offset += MAX_BATCH_SIZE) {
    const batch = pending.slice(offset, offset + MAX_BATCH_SIZE);
    const delivered = await submitBatch({ store, owner, captureClient, scheduleRetry, now, outcome }, batch);
    if (!delivered) return outcome;
  }
  return outcome;
}

export interface FlushOutcome {
  dropped: number;
  droppedIds: string[];
}

interface FlushContext {
  store: CaptureQueueStore;
  owner: string;
  captureClient: Client<typeof CaptureService>;
  scheduleRetry: (delay: number) => void;
  now: () => number;
  outcome: FlushOutcome;
}

async function submitBatch(context: FlushContext, batch: QueuedNotification[]): Promise<boolean> {
  const { store, owner, captureClient, scheduleRetry, now, outcome } = context;
  try {
    let response: SubmitNotificationsResponse;
    try {
      response = await captureClient.submitNotifications({
        notifications: batch.map((item) => item.notification),
      });
    } catch (error) {
      if (ConnectError.from(error).code !== Code.InvalidArgument) throw error;
      const [only] = batch;
      if (batch.length === 1 && only) {
        await store.dequeue(owner, only.clientId);
        outcome.dropped += 1;
        outcome.droppedIds.push(only.clientId);
        return true;
      }
      const middle = Math.ceil(batch.length / 2);
      return (await submitBatch(context, batch.slice(0, middle))) && (await submitBatch(context, batch.slice(middle)));
    }
    const unresolved: QueuedNotification[] = [];
    for (const item of batch) {
      const result = response.results.find((candidate) => candidate.notificationKey === item.notification.notificationKey);
      if (!result) {
        unresolved.push(item);
        continue;
      }
      if (result.result === SubmitResult.ACCEPTED || result.result === SubmitResult.DUPLICATE) {
        await store.dequeue(owner, item.clientId);
      } else if (result.result === SubmitResult.REJECTED) {
        if (result.rejectReason === SubmitRejectReason.NOT_ALLOWED || result.rejectReason === SubmitRejectReason.INVALID) {
          await store.dequeue(owner, item.clientId);
          outcome.dropped += 1;
          outcome.droppedIds.push(item.clientId);
        } else {
          await store.reject(owner, item.clientId, {
            reason: result.rejectReason,
            message: "Rejected",
            at: now(),
          });
        }
      } else {
        unresolved.push(item);
      }
    }
    if (unresolved.length > 0) {
      for (const item of unresolved) {
        await store.updateAttempts(owner, item.clientId, item.attempts + 1);
      }
      scheduleRetry(retryDelay(unresolved));
      return false;
    }
    return true;
  } catch {
    for (const item of batch) {
      await store.updateAttempts(owner, item.clientId, item.attempts + 1);
    }
    scheduleRetry(retryDelay(batch));
    return false;
  }
}

export function useCaptureQueue(
  captureClient: Client<typeof CaptureService>,
  getSettings: () => Promise<CaptureSettings>,
  _getAccessToken: () => Promise<string | null>,
  storage: QueueStorage,
): CaptureQueue {
  const [queued, setQueued] = useState<QueuedNotification[]>([]);
  const [online, setOnline] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [dropped, setDropped] = useState<number>(0);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [allowedPackages, setAllowedPackages] = useState<string[]>([]);
  const storeRef = useRef<CaptureQueueStore | null>(null);
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const retryAfterRef = useRef(0);

  useEffect(() => {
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
    let unsubscribe: (() => void) | undefined;
    let active = true;
    void import("@react-native-community/netinfo").then(({ default: NetInfo }) => {
      if (!active) return;
      unsubscribe = NetInfo.addEventListener((state) => {
        setOnline(state.isConnected !== false);
      });
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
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
      const outcome = await flushCaptureQueue(store, owner, captureClient, (delay) => {
        retryAfterRef.current = Date.now() + delay;
        setTimeout(() => void flushRef.current(), delay);
      });
      if (outcome.dropped > 0) setDropped((count) => count + outcome.dropped);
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

  return { queued, pending, rejected, online, syncing, dropped, ownerId, capture, flush, clearRejected };
}

export type { CapturedNotification, SubmitItemResult, SubmitResult, SubmitRejectReason, CaptureSettings } from "@fm/sdk/capture/v1/capture_pb";
