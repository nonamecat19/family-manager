import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNotesOpen } from "@fm/api";

import { closeWidgets, openWidgets } from "../widgets/membership";
import { sessionCodec } from "./codec.ts";
import { legacyQueue, localNoteStore, presence } from "./localStore";
import { OfflineSession, type SessionSnapshot } from "./session.ts";

export const OfflineContext = createContext<OfflineSession | null>(null);

export function useOffline(): OfflineSession | null {
  return useContext(OfflineContext);
}

const none: SessionSnapshot = {
  ready: false,
  member: false,
  broken: false,
  unstored: false,
  sending: false,
  edits: [],
  captures: [],
  uploads: [],
  drafts: [],
  unreadable: [],
  notice: 0,
};
const never = () => () => {};

export function useOfflineSnapshot(): SessionSnapshot {
  const session = useOffline();
  return useSyncExternalStore(session?.subscribe ?? never, session?.snapshot ?? (() => none), () => none);
}

const LEFT_RETRY_MS = 15_000;

export function useFamilyMembership(
  standing: "member" | "outside" | "unknown",
  refresh: () => Promise<void>,
  owner: string,
): { member: boolean; closed: boolean } {
  const session = useOffline();
  const { member } = useOfflineSnapshot();
  const { closed, setOpen } = useNotesOpen();
  const renewed = useRef(false);
  useEffect(() => {
    if (standing === "member") {
      renewed.current = false;
      setOpen(true);
      openWidgets();
      void session
        ?.confirmFamily()
        .catch((error: unknown) => console.warn("[notes] the membership was not stored", error));
    }
    if (standing !== "outside") return;
    setOpen(false);
    closeWidgets(owner);
    const leave = () => {
      void session
        ?.leaveFamily()
        .catch((error: unknown) => console.warn("[notes] the local copy of notes was not erased", error));
    };
    const renew = () => {
      void refresh().catch((error: unknown) => console.warn("[notes] the session was not renewed", error));
    };
    leave();
    if (!renewed.current) renew();
    renewed.current = true;
    const timer = setInterval(() => {
      leave();
      renew();
    }, LEFT_RETRY_MS);
    return () => clearInterval(timer);
  }, [standing, session, refresh, setOpen, owner]);
  return { member, closed: standing === "outside" || (closed && standing !== "member") };
}

export interface DraftText {
  text: string;
  setText: (next: string) => void;
  clear: (sent: string) => void;
}

export function useDraft(key: string): DraftText {
  const session = useOffline();
  useOfflineSnapshot();
  const [unkept, setUnkept] = useState<Record<string, string>>({});
  const setText = useCallback(
    (next: string) => {
      if (session) session.setDraft(key, next);
      else setUnkept((all) => ({ ...all, [key]: next }));
    },
    [session, key],
  );
  const clear = useCallback(
    (sent: string) => {
      if (session) session.clearDraft(key, sent);
      else setUnkept((all) => (all[key]?.trim() === sent.trim() ? { ...all, [key]: "" } : all));
    },
    [session, key],
  );
  return { text: session ? session.draft(key) : (unkept[key] ?? ""), setText, clear };
}

export function useOfflineSession(
  authenticated: boolean,
  userId: string,
  familyId: string,
): { session: OfflineSession | null; ready: boolean } {
  const session = useMemo(
    () =>
      authenticated && userId !== "" && localNoteStore
        ? new OfflineSession(
            { userId, familyId },
            { store: localNoteStore, codec: sessionCodec, presence, legacy: legacyQueue },
          )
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
