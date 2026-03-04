import { TITLE_LIMIT } from "@fm/api";
import { BlockType } from "@fm/sdk/notes/v1/notes_pb";
import type { CaptureSheetProps } from "@fm/ui/notes";
import { useRef, useState } from "react";

import { makeBlock } from "../editor/blocks.ts";
import { useI18n } from "../i18n/index.ts";
import { splitTitle } from "../newNote.ts";
import { useDraft } from "./context.ts";
import { useCaptureQueue } from "./queue.ts";

const CAPTURE_TITLE = "capture-title";
const CAPTURE_BODY = "capture-body";

export interface CaptureSheetInput {
  visible: boolean;
  onClose: () => void;
  notebooks: readonly { id: string; name: string }[];
  defaultNotebookId?: string;
}

function firstLine(text: string, untitled: string): string {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}…` : line || untitled;
}

export function useCaptureSheet({ visible, onClose, notebooks, defaultNotebookId = "" }: CaptureSheetInput): CaptureSheetProps {
  const { t } = useI18n();
  const queue = useCaptureQueue();
  const titleDraft = useDraft(CAPTURE_TITLE);
  const bodyDraft = useDraft(CAPTURE_BODY);
  const { text: title, setText: setTitle } = titleDraft;
  const { text: body, setText: setBody } = bodyDraft;
  const saving = useRef(false);
  const [asTask, setAsTask] = useState(false);
  const [notebookId, setNotebookId] = useState(defaultNotebookId);
  const [failed, setFailed] = useState(false);

  const reset = () => {
    titleDraft.clear(title);
    bodyDraft.clear(body);
    setAsTask(false);
    setFailed(false);
  };

  const save = async () => {
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (saving.current || (trimmedTitle === "" && trimmedBody === "")) return;
    const named = splitTitle(trimmedTitle, TITLE_LIMIT);
    saving.current = true;
    try {
      await queue.capture({
        notebookId,
        title: named.title === "" ? firstLine(trimmedBody, t("common.untitled")) : named.title,
        blocks: [
          ...(named.rest === "" ? [] : [makeBlock({ type: BlockType.PARAGRAPH, text: named.rest })]),
          makeBlock({ type: asTask ? BlockType.TODO : BlockType.PARAGRAPH, text: trimmedBody }),
        ],
      });
    } catch (error) {
      console.warn("[notes] the capture was not saved", error);
      setFailed(true);
      return;
    } finally {
      saving.current = false;
    }
    reset();
    onClose();
  };

  const notebook = notebooks.find((n) => n.id === notebookId);

  return {
    visible,
    onClose,
    labels: {
      title: t("capture.title"),
      online: t("capture.online"),
      offline: t("capture.offline"),
      close: t("common.close"),
      titlePlaceholder: t("capture.titlePlaceholder"),
      bodyPlaceholder: t("capture.bodyPlaceholder"),
      note: t("capture.kindNote"),
      task: t("capture.kindTask"),
      noNotebook: t("capture.noNotebook"),
      save: t("common.save"),
      failed: t("offline.captureNotSaved"),
    },
    online: queue.online,
    title,
    onChangeTitle: setTitle,
    body,
    onChangeBody: setBody,
    asTask,
    onKind: setAsTask,
    notebooks: notebooks.map((n) => ({ id: n.id, name: n.name })),
    notebookId,
    onNotebook: setNotebookId,
    status: queue.queued.length > 0 ? t("capture.queued", { count: queue.queued.length }) : notebook ? notebook.name : t("capture.noNotebook"),
    failed,
    onSave: () => void save(),
  };
}
