import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { sessionCodec } from "./codec.ts";
import { localNoteStore } from "./localStore";
import { OfflineSession, type SessionSnapshot } from "./session.ts";

export const OfflineContext = createContext<OfflineSession | null>(null);

export function useOffline(): OfflineSession | null {
  return useContext(OfflineContext);
}

const none: SessionSnapshot = { ready: false, broken: false, edits: [], unreadable: [], notice: 0 };
const never = () => () => {};

export function useOfflineSnapshot(): SessionSnapshot {
  const session = useOffline();
  return useSyncExternalStore(session?.subscribe ?? never, session?.snapshot ?? (() => none), () => none);
}

export function useOfflineSession(
  authenticated: boolean,
  userId: string,
  familyId: string,
): { session: OfflineSession | null; ready: boolean } {
  const session = useMemo(
    () =>
      authenticated && userId !== "" && localNoteStore
        ? new OfflineSession(localNoteStore, { userId, familyId }, sessionCodec)
        : null,
    [authenticated, userId, familyId],
  );
  const [settled, setSettled] = useState<OfflineSession | null>(null);

  useEffect(() => {
    if (!session) return;
    let live = true;
    session
      .load()
      .catch((error: unknown) => console.warn("[notes] the local store could not be opened", error))
      .finally(() => {
        if (live) setSettled(session);
      });
    return () => {
      live = false;
      session.close();
    };
  }, [session]);

  return { session, ready: session === null || settled === session };
}
