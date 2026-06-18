import { queryKeys, useScopedNotesClient } from "@fm/api";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";

import { prepareFile } from "../attachments/device";
import { base64Size, fileRefusal } from "../attachments/uploads.ts";
import { makeBlock } from "../editor/blocks.ts";
import { useOffline, useOfflineSnapshot } from "../offline/context.ts";
import { terminalRefusal } from "../offline/queue.ts";
import { useOnline } from "../offline/useOnline";
import { SHARING } from "./files";
import { discardShare, heldShares, photoUri, refuseShare, scanShares, useHeldShares } from "./holder.ts";
import { PHOTO_FAILED, deliverable, opensShareScreen, waiting, type HeldShare, type Viewer } from "./inbox.ts";

const RESCAN_MS = [1_500, 5_000, 15_000];
const RETRY_MS = 15_000;
const NOBODY: Viewer = { userId: "", familyId: "" };

export function useShareViewer(): Viewer {
  const session = useOffline();
  const userId = session?.scope.userId ?? "";
  const familyId = session?.scope.familyId ?? "";
  return useMemo(() => (session ? { userId, familyId } : NOBODY), [session, userId, familyId]);
}

export function useShareArrivals(): void {
  const viewer = useShareViewer();
  const router = useRouter();
  const shown = useRef(false);
  const pathname = usePathname();
  const here = useRef(pathname);
  here.current = pathname;

  useEffect(() => {
    if (!SHARING || viewer.userId === "") return;
    let live = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const scan = () => {
      void scanShares(viewer)
        .then((outcome) => {
          if (!live) return;
          const first = !shown.current;
          shown.current = true;
          const count = waiting(heldShares(), viewer).length;
          if (opensShareScreen(outcome, first, count, here.current === "/share")) router.push("/(app)/share");
        })
        .catch((error: unknown) => console.warn("[notes] shared items were not checked", error));
    };
    const burst = () => {
      for (const timer of timers) clearTimeout(timer);
      scan();
      timers = RESCAN_MS.map((delay) => setTimeout(scan, delay));
    };
    burst();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") burst();
    });
    return () => {
      live = false;
      for (const timer of timers) clearTimeout(timer);
      subscription.remove();
    };
  }, [viewer, router]);
}

export function useShareDelivery(): void {
  const session = useOffline();
  const snapshot = useOfflineSnapshot();
  const viewer = useShareViewer();
  const online = useOnline();
  const client = useScopedNotesClient();
  const queryClient = useQueryClient();
  const { held } = useHeldShares();
  const due = deliverable(held, viewer);
  const pending = due.map((item) => item.id).join();
  const sending = useRef(false);

  useEffect(() => {
    if (!SHARING || !online || pending === "" || !session || !snapshot.ready || !snapshot.member) return;
    const deliver = async (item: HeldShare) => {
      const saved = item.saved;
      if (!saved || saved.familyId !== session.scope.familyId || item.ownerId !== session.scope.userId) return;
      let noteId: string;
      let after: string;
      try {
        const { note } = await client.createNote({
          notebookId: saved.notebookId,
          title: saved.title,
          blocks: saved.body === "" ? [] : [makeBlock({ text: saved.body })],
          clientId: saved.clientId,
        });
        noteId = note?.id ?? "";
        after = note?.blocks.at(-1)?.id ?? "";
      } catch (error) {
        const refusal = terminalRefusal(error);
        if (refusal === null) throw error;
        await refuseShare(item.id, refusal);
        return;
      }
      if (noteId === "") throw new Error("the server answered without the new note");
      for (const [index, photo] of item.photos.entries()) {
        let prepared: Awaited<ReturnType<typeof prepareFile>>;
        try {
          prepared = await prepareFile({ uri: photoUri(photo.file), name: photo.name || photo.file, type: photo.type, size: photo.size });
        } catch (error) {
          console.warn("[notes] a shared photo could not be prepared", error);
          await refuseShare(item.id, PHOTO_FAILED);
          return;
        }
        const size = base64Size(prepared.data);
        if (fileRefusal(prepared.contentType, size)) {
          await refuseShare(item.id, PHOTO_FAILED);
          return;
        }
        if (session.scope.familyId !== saved.familyId || !session.snapshot().ready) throw new Error("the session changed");
        await session.queueUpload({ ...prepared, id: `share-${item.id}-${index}`, noteId, size, afterBlockId: after, queuedAt: Date.now() });
      }
      await discardShare(item.id, { userId: session.scope.userId, familyId: session.scope.familyId });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
    };
    const send = async () => {
      if (sending.current) return;
      sending.current = true;
      try {
        for (const item of deliverable(heldShares(), { userId: session.scope.userId, familyId: session.scope.familyId })) {
          await deliver(item);
        }
      } catch (error) {
        console.warn("[notes] shared items wait for the next attempt", error);
      } finally {
        sending.current = false;
      }
    };
    void send();
    const timer = setInterval(() => void send(), RETRY_MS);
    return () => clearInterval(timer);
  }, [online, pending, session, snapshot.ready, snapshot.member, client, queryClient]);
}
