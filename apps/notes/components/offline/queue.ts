import { Code, ConnectError } from "@connectrpc/connect";
import { errorReason, queryKeys, translateFailure, useScopedNotesClient } from "@fm/api";
import { useAuth } from "@fm/auth";
import { useQueryClient } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ownerFileKey } from "./identity.ts";
import { localNoteStore } from "./localStore";
import { storeBackedQueue } from "./queueStorage.ts";
import { useOnline } from "./useOnline.ts";
import {
  QueueOwnerError,
  createQueueStore,
  newClientId,
  type QueuedNote,
  type QueueStorage,
} from "./store.ts";


export type { QueuedNote, QueueRejection } from "./store.ts";
export { newClientId } from "./store.ts";

const RETRY_COOLDOWN_MS = 15_000;

function handle(ownerId: string): File | null {
  try {
    return new File(Paths.document, `capture-queue-${ownerFileKey(ownerId)}.json`);
  } catch {
    return null;
  }
}

const fileStorage: QueueStorage = {
  read: async (ownerId) => {
    const file = handle(ownerId);
    if (!file) throw new Error("capture queue storage is unavailable");
    if (!file.exists) return null;
    return await file.text();
  },
  write: async (ownerId, contents) => {
    const file = handle(ownerId);
    if (!file) throw new Error("capture queue storage is unavailable");
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    await file.write(contents);
  },
};

const legacyFiles = {
  read: fileStorage.read,
  remove: async (ownerId: string) => {
    const file = handle(ownerId);
    if (file?.exists) file.delete();
  },
};

const store = createQueueStore(localNoteStore ? storeBackedQueue(localNoteStore, legacyFiles) : fileStorage);

let flushing = false;
let retryAfter = 0;

const syncListeners = new Set<(next: boolean) => void>();

function setFlushing(next: boolean) {
  flushing = next;
  for (const listener of syncListeners) listener(next);
}

export const queueSnapshot = store.snapshot;
export const queueOwner = store.owner;
export const subscribeToQueue = store.subscribe;
export const hydrateQueue = store.hydrate;
export const enqueueNote = store.enqueue;
export const dequeueNote = store.dequeue;

export async function resetCaptureQueue(): Promise<void> {
  retryAfter = 0;
  await store.reset();
}

export interface CaptureQueue {
  queued: QueuedNote[];
  pending: QueuedNote[];
  rejected: QueuedNote[];
  online: boolean;
  syncing: boolean;
  ownerId: string | null;
  capture: (note: Omit<QueuedNote, "clientId" | "capturedAt" | "rejection">) => Promise<void>;
  flush: () => Promise<void>;
  refile: (clientId: string, notebookId?: string) => Promise<void>;
  discard: (clientId: string) => Promise<void>;
}

export function useCaptureQueue(): CaptureQueue {
  const { status, claims } = useAuth();
  const [queued, setQueued] = useState<QueuedNote[]>(() =>
    status === "authenticated" && claims?.userId && queueOwner() === claims.userId ? queueSnapshot() : [],
  );
  const online = useOnline();
  const [syncing, setSyncing] = useState(flushing);
  const notesClient = useScopedNotesClient();
  const queryClient = useQueryClient();
  const clientRef = useRef(notesClient);
  const ownerId = status === "authenticated" && claims?.userId ? claims.userId : null;
  const familyId = claims?.familyId ?? "";
  const ownerRef = useRef<string | null>(ownerId);
  const familyRef = useRef(familyId);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
      ownerRef.current = null;
      familyRef.current = "";
    },
    [],
  );

  useEffect(() => {
    clientRef.current = notesClient;
    familyRef.current = familyId;
    ownerRef.current = ownerId;
  });

  useEffect(() => subscribeToQueue(setQueued), []);

  useEffect(() => {
    if (!ownerId) {
      setQueued(queueSnapshot());
      return;
    }
    void hydrateQueue(ownerId).then(() => setQueued(queueSnapshot()));
  }, [ownerId]);

  useEffect(() => {
    syncListeners.add(setSyncing);
    setSyncing(flushing);
    return () => {
      syncListeners.delete(setSyncing);
    };
  }, []);

  const flush = useCallback(async () => {
    const owner = ownerRef.current;
    const client = clientRef.current;
    const family = familyRef.current;
    if (!owner || family === "") return;
    if (flushing || Date.now() < retryAfter) {
      if (!retryTimer.current) {
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null;
          void flush();
        }, RETRY_COOLDOWN_MS);
      }
      return;
    }
    setFlushing(true);
    try {
      await hydrateQueue(owner);
      if (queueOwner() !== owner || ownerRef.current !== owner) return;
      const pending = queueSnapshot().filter((item) => !item.rejection);
      if (pending.length === 0) return;
      for (const item of pending) {
        if (!item.familyId || item.familyId !== family) {
          await store.reject(owner, item.clientId, {
            reason: item.familyId ? FAMILY_CHANGED : FAMILY_UNKNOWN,
            at: Date.now(),
          });
          continue;
        }
        try {
          await client.createNote({
            notebookId: item.notebookId,
            title: item.title,
            blocks: item.blocks,
            clientId: item.clientId,
          });
        } catch (error) {
          const refusal = terminalRefusal(error);
          if (refusal === null) throw error;
          await store.reject(owner, item.clientId, { reason: refusal, at: Date.now() });
          continue;
        }
        await dequeueNote(owner, item.clientId);
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      }
    } catch (error) {
      if (error instanceof QueueOwnerError) {
        return;
      }
      console.warn("[notes] capture queue flush stopped", error);
      retryAfter = Date.now() + RETRY_COOLDOWN_MS;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => void flush(), RETRY_COOLDOWN_MS);
    } finally {
      setFlushing(false);
    }
  }, [queryClient]);

  const capture = useCallback(
    async (note: Omit<QueuedNote, "clientId" | "capturedAt" | "rejection">) => {
      const owner = ownerRef.current;
      const family = familyRef.current;
      if (!owner || family === "") throw new QueueOwnerError("the signed-in user", null);
      await hydrateQueue(owner);
      await enqueueNote(owner, {
        ...note,
        clientId: newClientId(),
        capturedAt: Date.now(),
        familyId: family,
      });
      if (online) void flush();
    },
    [flush, online],
  );

  const refile = useCallback(
    async (clientId: string, notebookId = "") => {
      const owner = ownerRef.current;
      if (!owner) return;
      await store.refile(owner, clientId, notebookId, familyRef.current);
      retryAfter = 0;
      await flush();
    },
    [flush],
  );

  const discard = useCallback(async (clientId: string) => {
    const owner = ownerRef.current;
    if (owner) await dequeueNote(owner, clientId);
  }, []);

  useEffect(() => {
    if (online && ownerId && queued.some((item) => !item.rejection)) void flush();
  }, [online, ownerId, queued, flush]);

  const pending = useMemo(() => queued.filter((item) => !item.rejection), [queued]);
  const rejected = useMemo(() => queued.filter((item) => item.rejection), [queued]);

  return { queued, pending, rejected, online, syncing, ownerId, capture, flush, refile, discard };
}

export const FAMILY_CHANGED = "family_changed";
export const FAMILY_UNKNOWN = "family_unknown";

export function refusalText(reason: string, fallback: string): string {
  return translateFailure(Code[reason as keyof typeof Code], reason) ?? fallback;
}

function terminalRefusal(error: unknown): string | null {
  if (!(error instanceof ConnectError)) return null;
  if (errorReason(error) === "no_family") return null;
  switch (error.code) {
    case Code.PermissionDenied:
    case Code.NotFound:
    case Code.InvalidArgument:
    case Code.FailedPrecondition:
      return errorReason(error) ?? Code[error.code];
    default:
      return null;
  }
}
