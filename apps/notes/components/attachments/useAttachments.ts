import { Code, ConnectError } from "@connectrpc/connect";
import { queryKeys, useOnNotesRefused, useScopedNotesClient } from "@fm/api";
import { BlockType } from "@fm/sdk/notes/v1/notes_pb";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { makeBlock } from "../editor/blocks.ts";
import { useOffline, useOfflineSnapshot } from "../offline/context.ts";
import { terminalRefusal } from "../offline/queue.ts";
import { useOnline } from "../offline/useOnline";
import { putBytes } from "./bytes.ts";
import { prepareFile, releasePicked, type Picked } from "./device";
import { thumbs } from "./thumbs";
import { UNREADABLE, attachmentIdOf, base64Size, deliverUpload, fileRefusal, uploadRequest, type QueuedUpload } from "./uploads.ts";

const RETRY_MS = 15_000;

let counter = 0;

function newUploadId(): string {
  counter += 1;
  return `u${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

type UploadQueue = Pick<NonNullable<ReturnType<typeof useOffline>>, "queueUpload">;

export async function queuePicked(
  session: UploadQueue | null,
  picked: readonly Picked[],
  noteId: string,
  afterBlockId: string,
): Promise<string[]> {
  if (!session) throw new Error("the local store is not available");
  const refused: string[] = [];
  for (const file of picked) {
    const early = fileRefusal(file.type, file.size);
    if (early) {
      refused.push(early);
      releasePicked(file);
      continue;
    }
    try {
      const prepared = await prepareFile(file);
      const size = base64Size(prepared.data);
      const late = fileRefusal(prepared.contentType, size);
      if (late) {
        refused.push(late);
        releasePicked(file);
        continue;
      }
      await session.queueUpload({ ...prepared, id: newUploadId(), noteId, size, afterBlockId, queuedAt: Date.now() });
      releasePicked(file);
    } catch (error) {
      console.warn("[notes] a picked file was not added and its copy is kept", error);
      refused.push(UNREADABLE);
    }
  }
  return refused;
}

export function useNoteUploads(noteId: string) {
  const session = useOffline();
  const { uploads } = useOfflineSnapshot();
  const waiting = useMemo(() => uploads.filter((item) => item.noteId === noteId), [uploads, noteId]);

  const add = useCallback(
    (picked: readonly Picked[], afterBlockId: string): Promise<string[]> => queuePicked(session, picked, noteId, afterBlockId),
    [session, noteId],
  );

  const discard = useCallback((id: string) => session?.discardUpload(id), [session]);
  const retry = useCallback(
    (item: QueuedUpload) => session?.updateUpload({ ...item, rejection: undefined }),
    [session],
  );

  return { waiting, add, discard, retry };
}

export function useUploadDelivery(): void {
  const session = useOffline();
  const { uploads } = useOfflineSnapshot();
  const online = useOnline();
  const client = useScopedNotesClient();
  const queryClient = useQueryClient();
  const pending = uploads.filter((item) => !item.rejection).map((item) => item.id).join();

  useEffect(() => {
    if (!online || pending === "" || !session) return;
    const send = () =>
      session
        .sendUploads((item) =>
          deliverUpload(item, {
            begin: async (current) => {
              const answer = await client.createAttachmentUpload(uploadRequest(current));
              return { attachmentId: answer.attachment?.id ?? "", uploadUrl: answer.uploadUrl };
            },
            put: putBytes,
            confirm: async (attachmentId) => {
              await client.confirmAttachmentUpload({ attachmentId });
            },
            place: async (current, attachmentId) => {
              const block = makeBlock({ id: `img${current.id}`, type: BlockType.IMAGE, imageUrl: `attachment:${attachmentId}` });
              await client.applyNoteOps({
                noteId: current.noteId,
                ops: [{ opId: `upload-${current.id}`, op: { case: "insertBlock", value: { block, afterBlockId: current.afterBlockId } } }],
              });
            },
            progress: (current) => session.updateUpload(current),
            refusalOf: terminalRefusal,
            notUploaded: (error) => error instanceof ConnectError && error.code === Code.FailedPrecondition,
          }).then((refusal) => {
            if (refusal === null) {
              void queryClient.invalidateQueries({ queryKey: queryKeys.note(item.noteId) });
              void queryClient.invalidateQueries({ queryKey: queryKeys.noteAttachments(item.noteId) });
            }
            return refusal;
          }),
        )
        .catch((error: unknown) => console.warn("[notes] files wait for the next attempt", error));
    void send();
    const timer = setInterval(() => void send(), RETRY_MS);
    return () => clearInterval(timer);
  }, [online, pending, session, client, queryClient]);
}

export function useAttachmentLink() {
  const client = useScopedNotesClient();
  return useCallback(async (attachmentId: string) => (await client.getAttachmentUrl({ attachmentId })).url, [client]);
}

export interface Thumbnail {
  uri: string | null;
  failed: boolean;
}

const LOADING: Thumbnail = { uri: null, failed: false };

export function useThumbnails(noteId: string, imageUrls: readonly string[]): (imageUrl: string) => Thumbnail {
  const session = useOffline();
  const link = useAttachmentLink();
  const owner = session ? `${session.scope.familyId}:${session.scope.userId}` : "";
  const prefix = `${owner}/${noteId}/`;
  const wanted = [...new Set(imageUrls.map(attachmentIdOf).filter((id) => id !== ""))].sort().join(",");
  const [shown, setShown] = useState<Record<string, Thumbnail>>({});

  useEffect(() => {
    if (owner === "" || wanted === "") return;
    let live = true;
    for (const attachmentId of wanted.split(",")) {
      const key = `${prefix}${attachmentId}`;
      thumbs
        .get(owner, noteId, attachmentId, () => link(attachmentId))
        .then((uri) => live && setShown((current) => ({ ...current, [key]: { uri, failed: false } })))
        .catch((error: unknown) => {
          console.warn("[notes] a photo could not be shown", error);
          if (live) setShown((current) => ({ ...current, [key]: { uri: null, failed: true } }));
        });
    }
    return () => {
      live = false;
      setShown({});
    };
  }, [owner, noteId, prefix, wanted, link]);

  return (imageUrl) => shown[`${prefix}${attachmentIdOf(imageUrl)}`] ?? LOADING;
}

export function useThumbnailLifecycle(owner: string, closed: boolean): void {
  useEffect(() => {
    thumbs.keepOnly(closed ? "" : owner);
  }, [owner, closed]);
  const forget = useCallback((ids: readonly string[]) => thumbs.forgetNotes(owner, ids), [owner]);
  useOnNotesRefused(forget);
}
