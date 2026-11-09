import { toErrorText, usePurgeNote, useRestoreNote, useTrashedNotes } from "@fm/api";
import { Button, ErrorText, Loading, Screen, ScreenHeader, ScrollBody, Sheet } from "@fm/ui/notes-app";
import { TrashList } from "@fm/ui/notes";
import { useRouter } from "expo-router";
import { useState } from "react";

import { trashDaysLeft } from "../../components/history.ts";
import { toDate, useI18n } from "../../components/i18n/index.ts";

export default function TrashScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const trashed = useTrashedNotes();
  const restore = useRestoreNote();
  const purge = usePurgeNote();
  const [purging, setPurging] = useState("");
  const failed = trashed.error ?? restore.error ?? purge.error;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("trash.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        {failed ? <ErrorText>{toErrorText(failed, t("common.loadFailed"))}</ErrorText> : null}
        {trashed.isPending ? (
          <Loading />
        ) : (
          <TrashList
            entries={(trashed.data ?? []).map((note) => ({
              id: note.id,
              title: note.title || t("common.untitled"),
              detail: t("trash.daysLeft", { count: trashDaysLeft(toDate(note.deletedAt)) }),
            }))}
            restoreLabel={t("trash.restore")}
            purgeLabel={t("trash.purge")}
            emptyTitle={t("trash.empty")}
            emptyBody={t("trash.emptyBody")}
            onRestore={(id) => restore.mutate(id)}
            onPurge={setPurging}
          />
        )}
      </ScrollBody>
      <Sheet visible={purging !== ""} onClose={() => setPurging("")} title={t("trash.purgeConfirm")}>
        <Button
          tone="danger"
          title={t("trash.purge")}
          onPress={() => {
            purge.mutate(purging);
            setPurging("");
          }}
        />
      </Sheet>
    </Screen>
  );
}
