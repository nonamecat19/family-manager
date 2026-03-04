import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";

import { useHomeFeed } from "../../../components/home/useHomeFeed.ts";
import { useQuickCapture } from "../../../components/home/useQuickCapture.ts";
import { useI18n } from "../../../components/i18n/index.ts";
import { useCaptureSheet } from "../../../components/offline/useCaptureSheet.ts";
import { useIsDesktop, useShell } from "../../../components/shell/context.ts";
import { useSortSheet } from "../../../components/shell/useNoteList.ts";
import { ActionSheet, Screen } from "@fm/ui/notes-app";
import { CaptureSheet, NotesHome, NotesPlaceholder } from "@fm/ui/notes";

export default function NotebookScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const notebookId = id ?? "";
  const desktop = useIsDesktop();
  const shell = useShell();
  const sort = useSortSheet();

  const { select } = shell;
  useEffect(() => {
    if (notebookId !== "") select("notebook", notebookId);
  }, [notebookId, select]);

  const notebook = shell.notebooks.find((n) => n.id === notebookId);
  const feed = useHomeFeed({
    title: notebook?.name ?? t("list.title"),
    notebookId,
    enabled: !desktop && notebookId !== "",
    sort: shell.sort,
    actions: [
      { icon: "sort-ascending", label: t("list.sort"), onPress: sort.open, testID: "home-sort" },
    ],
  });
  const capture = useQuickCapture(notebookId, shell.openCapture, notebook ? notebook.ownerUserId : null);
  const sheet = useCaptureSheet({ visible: shell.captureVisible, onClose: shell.closeCapture, notebooks: shell.notebooks, defaultNotebookId: notebookId });

  if (desktop) {
    return (
      <NotesPlaceholder
        title={t("list.pickANote")}
        body={t("list.pickANoteBody")}
        action={{ label: t("list.newNote"), onPress: () => shell.newNote() }}
      />
    );
  }

  return (
    <Screen>
      <NotesHome {...feed} capture={capture.bar} notice={capture.notice} />
      <ActionSheet visible={sort.visible} title={sort.title} actions={sort.actions} onClose={sort.onClose} testID="action" />
      <CaptureSheet {...sheet} />
    </Screen>
  );
}
