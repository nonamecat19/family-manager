import { useRouter } from "expo-router";

import { useI18n } from "../i18n/index.ts";
import { useOffline, useOfflineSnapshot } from "./context.ts";
import { useCaptureQueue } from "./queue.ts";

export interface SyncStatus {
  label: string;
  tone: "offline" | "busy" | "failed";
  press: () => void;
}

export function useSyncStatus(): SyncStatus | null {
  const { t } = useI18n();
  const router = useRouter();
  const session = useOffline();
  const review = () => router.push("/(app)/settings");
  const snapshot = useOfflineSnapshot();
  const queue = useCaptureQueue();
  const refused = snapshot.edits.filter(({ edit }) => edit.rejected).length;
  const stray = snapshot.drafts.filter((draft) => draft.stray).length;
  const failed = refused + queue.rejected.length + snapshot.unreadable.length + stray;
  const waiting = snapshot.edits.length - refused + queue.pending.length;
  if (snapshot.broken || snapshot.unstored) return { tone: "failed", label: t("note.notStored"), press: review };
  if (failed > 0) return { tone: "failed", label: t("offline.notSent", { count: failed }), press: review };
  if (snapshot.notice > 0) {
    return {
      tone: "failed",
      label: t("offline.familyNotice", { count: snapshot.notice }),
      press: () => void session?.dismissNotice(),
    };
  }
  if (!queue.online) {
    return {
      tone: "offline",
      label: waiting > 0 ? t("offline.offlineWaiting", { count: waiting }) : t("offline.offline"),
      press: review,
    };
  }
  if (waiting > 0) return { tone: "busy", label: t("offline.sending", { count: waiting }), press: review };
  return null;
}
