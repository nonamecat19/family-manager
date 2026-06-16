import { TITLE_LIMIT, useCreateNote, useDeleteNote, useShares } from "@fm/api";
import { useAuth } from "@fm/auth";
import { BlockType } from "@fm/sdk/notes/v1/notes_pb";
import type { CaptureBarProps, HomeNotice } from "@fm/ui/notes";
import { useCallback, useEffect, useRef, useState } from "react";

import { pickFiles } from "../attachments/device";
import { queuePicked } from "../attachments/useAttachments.ts";
import { makeBlock } from "../editor/index.ts";
import { useI18n } from "../i18n/index.ts";
import { useCaptureQueue, useDraft, useOffline, useOfflineSnapshot } from "../offline/index.ts";
import { useMemberDirectory } from "../share.tsx";
import { captureAudience, draftCapture } from "./feed.ts";

const NOTICE_MS = 8_000;
const KINDS = { paragraph: BlockType.PARAGRAPH, todo: BlockType.TODO } as const;

interface Saved {
  message: string;
  text: string;
  checklist: boolean;
  clientId?: string;
  noteId?: string;
}

export interface QuickCapture {
  bar: CaptureBarProps;
  notice?: HomeNotice;
}

export function useQuickCapture(notebookId: string, openFull: () => void): QuickCapture {
  const { t, format } = useI18n();
  const { claims } = useAuth();
  const userId = claims?.userId ?? "";
  const queue = useCaptureQueue();
  const session = useOffline();
  const { uploads } = useOfflineSnapshot();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const shares = useShares({ notebookId });
  const { nameOf } = useMemberDirectory();
  const draft = useDraft(`home-capture:${notebookId}`);
  const [checklist, setChecklist] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [problem, setProblem] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  const save = useCallback(async () => {
    const typed = draft.text;
    const made = draftCapture(typed, checklist, KINDS, TITLE_LIMIT, t("capture.checklistTitle"));
    if (!made || busy.current) return;
    busy.current = true;
    setProblem("");
    try {
      const clientId = await queue.capture({ notebookId, title: made.title, blocks: made.blocks.map((block) => makeBlock(block)) });
      draft.clear(typed);
      setSaved({ message: queue.online ? t("capture.saved") : t("capture.savedOffline"), text: typed, checklist, clientId });
      if (queue.online) void queue.flush();
    } catch (error) {
      console.warn("[notes] the capture was not saved", error);
      setProblem(t("offline.captureNotSaved"));
    } finally {
      busy.current = false;
    }
  }, [draft, checklist, queue, notebookId, t]);

  const addPhoto = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setProblem("");
    try {
      const picked = await pickFiles("photos");
      if (picked.length === 0) return;
      const typed = draft.text;
      const made = draftCapture(typed, false, KINDS, TITLE_LIMIT, "");
      const first = makeBlock({ text: made?.blocks[0]?.text ?? "" });
      const note = await createNote.mutateAsync({ notebookId, title: made?.title || t("capture.photoTitle"), blocks: [first] });
      if (!note) throw new Error("the photo note was not created");
      const refused = await queuePicked(session, picked, note.id, first.id);
      draft.clear(typed);
      setSaved({ message: t("capture.photoSaved"), text: typed, checklist: false, noteId: note.id });
      if (refused.length > 0) setProblem(t("capture.photoRefused", { count: refused.length }));
    } catch (error) {
      console.warn("[notes] the photo note was not saved", error);
      setProblem(t("capture.photoFailed"));
    } finally {
      busy.current = false;
    }
  }, [draft, createNote, notebookId, session, t]);

  const undo = useCallback(() => {
    const last = saved;
    if (!last) return;
    setSaved(null);
    const noteId = last.noteId ?? (last.clientId ? session?.created.get(last.clientId) : undefined);
    const waiting = last.clientId !== undefined && queue.queued.some((item) => item.clientId === last.clientId);
    if (waiting && last.clientId) void queue.discard(last.clientId);
    else if (noteId) {
      for (const upload of uploads.filter((item) => item.noteId === noteId)) void session?.discardUpload(upload.id);
      deleteNote.mutate(noteId);
    }
    if (draft.text.trim() === "") draft.setText(last.text);
    setChecklist(last.checklist);
  }, [saved, session, queue, uploads, deleteNote, draft]);

  const audience = captureAudience(notebookId === "" ? [] : (shares.data ?? []), nameOf, userId);
  const audienceLabel =
    audience.kind === "family"
      ? t("capture.audienceFamily")
      : audience.kind === "people"
        ? t("capture.audiencePeople", { names: format.list(audience.names) })
        : t("capture.audienceMe");

  return {
    bar: {
      value: draft.text,
      onChangeText: draft.setText,
      placeholder: checklist ? t("capture.checklistPlaceholder") : t("capture.placeholder"),
      submitLabel: t("capture.save"),
      onSubmit: () => void save(),
      audience: { label: problem || audienceLabel, shared: audience.kind !== "me" },
      checklist: {
        label: t("capture.checklist"),
        active: checklist,
        onToggle: () => setChecklist((on) => !on),
        testID: "capture-checklist",
      },
      photo: {
        label: queue.online ? t("capture.photo") : t("capture.photoOffline"),
        disabled: !queue.online,
        onPress: () => void addPhoto(),
        testID: "capture-photo",
      },
      expand: { label: t("capture.open"), onPress: openFull, testID: "capture-open" },
      inputTestID: "capture-field",
      submitTestID: "capture-field-save",
    },
    notice: saved ? { message: saved.message, actionLabel: t("format.undo"), onAction: undo } : undefined,
  };
}
