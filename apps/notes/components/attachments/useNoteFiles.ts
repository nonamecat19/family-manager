import { useNoteAttachments } from "@fm/api";
import type { FileItem, NoteFilesPanelProps } from "@fm/ui/notes";
import { useState } from "react";
import { Linking } from "react-native";

import { useI18n } from "../i18n/index.ts";
import { refusalText } from "../offline/queue.ts";
import { cameraProblem } from "./camera.ts";
import { CAN_TAKE_PHOTO, pickFiles, type PickSource, type Picked } from "./device";
import { usePasteAndDrop } from "./paste";
import { useAttachmentLink, useNoteUploads } from "./useAttachments.ts";
import { fileSize } from "./fileSize.ts";
import { TOO_LARGE, UNREADABLE, UNSUPPORTED } from "./uploads.ts";

const SOURCES = [
  { source: "camera", icon: "camera", label: "files.camera" },
  { source: "photos", icon: "image", label: "files.photos" },
  { source: "files", icon: "file-text", label: "files.file" },
] as const satisfies readonly { source: PickSource; icon: string; label: string }[];

const OFFERED = SOURCES.filter((entry) => CAN_TAKE_PHOTO || entry.source !== "camera");


export function useNoteFiles(noteId: string, canEdit: boolean, afterBlockId: string): NoteFilesPanelProps {
  const { t, format } = useI18n();
  const uploads = useNoteUploads(noteId);
  const attachments = useNoteAttachments(noteId);
  const link = useAttachmentLink();
  const [problem, setProblem] = useState("");
  const [settingsOffered, setSettingsOffered] = useState(false);

  const add = (picked: Picked[]) => {
    if (picked.length === 0) return;
    setProblem("");
    setSettingsOffered(false);
    uploads
      .add(picked, afterBlockId)
      .then((refused) => {
        if (refused.includes(TOO_LARGE)) setProblem(t("files.tooLarge"));
        else if (refused.includes(UNSUPPORTED)) setProblem(t("files.unsupported"));
        else if (refused.includes(UNREADABLE)) setProblem(t("files.unreadable"));
      })
      .catch((error: unknown) => {
        console.warn("[notes] a picked file was not added", error);
        setProblem(t("files.unreadable"));
      });
  };

  usePasteAndDrop(canEdit, add);

  const pick = (source: PickSource) => {
    pickFiles(source)
      .then(add)
      .catch((error: unknown) => {
        const camera = cameraProblem(error);
        if (camera) {
          setProblem(t(camera.key));
          setSettingsOffered(camera.openSettings);
          return;
        }
        console.warn("[notes] the picker did not open", error);
        setSettingsOffered(false);
        setProblem(t("files.unreadable"));
      });
  };

  const waiting: FileItem[] = uploads.waiting.map((item) => ({
    id: item.id,
    name: item.fileName,
    failed: Boolean(item.rejection),
    detail: item.rejection
      ? t("files.failed", { reason: refusalText(item.rejection.reason, item.rejection.reason) })
      : t("files.waiting"),
    actions: [
      ...(item.rejection ? [{ label: t("files.retry"), onPress: () => void uploads.retry(item) }] : []),
      { label: t("files.remove"), tone: "danger" as const, onPress: () => void uploads.discard(item.id) },
    ],
  }));
  const kept: FileItem[] = (attachments.data ?? [])
    .filter((file) => !file.contentType.startsWith("image/"))
    .map((file) => ({
      id: file.id,
      name: file.fileName,
      detail: fileSize(file.sizeBytes, t, format.number),
      onOpen: () => {
        link(file.id)
          .then((url) => Linking.openURL(url))
          .catch((error: unknown) => console.warn("[notes] a file could not be opened", error));
      },
    }));

  return {
    title: t("files.title"),
    sources: canEdit
      ? OFFERED.map(({ source, icon, label }) => ({ key: source, icon, label: t(label), onPress: () => pick(source) }))
      : [],
    problem,
    problemAction: settingsOffered
      ? {
          label: t("files.openSettings"),
          onPress: () => {
            Linking.openSettings().catch((error: unknown) => console.warn("[notes] settings did not open", error));
          },
        }
      : undefined,
    items: [...waiting, ...kept],
  };
}
