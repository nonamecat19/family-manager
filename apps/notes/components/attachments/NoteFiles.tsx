import { useNoteAttachments } from "@fm/api";
import { IconButton, organic } from "@fm/ui/notes-app";
import { FailureNote, FileList, PhotoBlock, type FileItem } from "@fm/ui/notes";
import { useState } from "react";
import { Linking, View } from "react-native";

import { useI18n } from "../i18n/index.ts";
import { refusalText } from "../offline/queue.ts";
import { CAN_TAKE_PHOTO, pickFiles, type PickSource, type Picked } from "./device";
import { usePasteAndDrop } from "./paste";
import { useAttachmentLink, useNoteUploads, useThumbnail } from "./useAttachments.ts";
import { TOO_LARGE, UNSUPPORTED } from "./uploads.ts";

const SOURCES = [
  { source: "camera", icon: "camera", label: "files.camera" },
  { source: "photos", icon: "image", label: "files.photos" },
  { source: "files", icon: "file-text", label: "files.file" },
] as const satisfies readonly { source: PickSource; icon: string; label: string }[];

const OFFERED = SOURCES.filter((entry) => CAN_TAKE_PHOTO || entry.source !== "camera");

function megabytes(size: number): string {
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function NotePhoto({ noteId, imageUrl }: { noteId: string; imageUrl: string }) {
  const { t } = useI18n();
  const { uri, failed } = useThumbnail(noteId, imageUrl);
  return <PhotoBlock uri={uri} label={t("files.photo")} status={t(failed ? "files.photoUnavailable" : "files.photoLoading")} />;
}

export function NoteFiles({ noteId, canEdit, afterBlockId }: { noteId: string; canEdit: boolean; afterBlockId: string }) {
  const { t } = useI18n();
  const uploads = useNoteUploads(noteId);
  const attachments = useNoteAttachments(noteId);
  const link = useAttachmentLink();
  const [problem, setProblem] = useState("");

  const add = (picked: Picked[]) => {
    if (picked.length === 0) return;
    setProblem("");
    uploads
      .add(picked, afterBlockId)
      .then((refused) => {
        if (refused.includes(TOO_LARGE)) setProblem(t("files.tooLarge"));
        else if (refused.includes(UNSUPPORTED)) setProblem(t("files.unsupported"));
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
        console.warn("[notes] the picker did not open", error);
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
      detail: megabytes(file.sizeBytes),
      onOpen: () => {
        link(file.id)
          .then((url) => Linking.openURL(url))
          .catch((error: unknown) => console.warn("[notes] a file could not be opened", error));
      },
    }));

  return (
    <View className="gap-2 pt-3">
      {canEdit ? (
        <View className="flex-row gap-1.5">
          {OFFERED.map(({ source, icon, label }) => (
            <IconButton key={source} icon={icon} label={t(label)} size={18} color={organic.neutral[800]} onPress={() => pick(source)} />
          ))}
        </View>
      ) : null}
      {problem !== "" ? <FailureNote message={problem} /> : null}
      <FileList title={t("files.title")} items={[...waiting, ...kept]} />
    </View>
  );
}
