import { Code, ConnectError } from "@connectrpc/connect";
import { errorReason, queryKeys, translateFailure, useScopedNotesClient } from "@fm/api";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";

import { newClientId, type QueuedNote } from "./captures.ts";
import { useOffline, useOfflineSnapshot } from "./context.ts";
import { deliverCapture } from "./deliver.ts";
import { useOnline } from "./useOnline";

const RETRY_MS = 15_000;

export interface CaptureQueue {
  queued: QueuedNote[];
  pending: QueuedNote[];
  rejected: QueuedNote[];
  online: boolean;
  syncing: boolean;
  capture: (note: Pick<QueuedNote, "notebookId" | "title" | "blocks">) => Promise<string>;
  flush: () => Promise<void>;
  refile: (clientId: string) => Promise<void>;
  discard: (clientId: string) => Promise<void>;
}

export function useCaptureQueue(): CaptureQueue {
  const session = useOffline();
  const snapshot = useOfflineSnapshot();
  const online = useOnline();
  const client = useScopedNotesClient();
  const queryClient = useQueryClient();

  const flush = useCallback(async () => {
    try {
      await session?.sendCaptures(async (item) => {
        const refusal = await deliverCapture(item, (request) => client.createNote(request), terminalRefusal, session.created);
        if (refusal === null) void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        return refusal;
      });
    } catch (error) {
      console.warn("[notes] captures wait for the next attempt", error);
    }
  }, [session, client, queryClient]);

  const capture = useCallback(
    async (note: Pick<QueuedNote, "notebookId" | "title" | "blocks">) => {
      if (!session) throw new Error("the local store is not available");
      const clientId = newClientId();
      await session.capture({ ...note, clientId, capturedAt: Date.now() });
      return clientId;
    },
    [session],
  );

  const refile = useCallback(
    async (clientId: string) => {
      await session?.refile(clientId);
      await flush();
    },
    [session, flush],
  );

  const discard = useCallback(async (clientId: string) => session?.discardCapture(clientId), [session]);

  const queued = snapshot.captures;
  const pending = useMemo(() => queued.filter((item) => !item.rejection), [queued]);
  const rejected = useMemo(() => queued.filter((item) => item.rejection), [queued]);

  return { queued, pending, rejected, online, syncing: snapshot.sending, capture, flush, refile, discard };
}

export function useCaptureDelivery(): void {
  const { pending, online, flush } = useCaptureQueue();
  const waiting = pending.map((item) => item.clientId).join();
  useEffect(() => {
    if (!online || waiting === "") return;
    void flush();
    const timer = setInterval(() => void flush(), RETRY_MS);
    return () => clearInterval(timer);
  }, [online, waiting, flush]);
}

export function refusalText(reason: string, fallback: string): string {
  return translateFailure(Code[reason as keyof typeof Code], reason) ?? fallback;
}

export function terminalRefusal(error: unknown): string | null {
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
