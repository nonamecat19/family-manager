import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { useHomeFeed } from "../../../components/home/useHomeFeed.ts";
import { useQuickCapture } from "../../../components/home/useQuickCapture.ts";
import { useI18n } from "../../../components/i18n/index.ts";
import { CaptureSheet } from "../../../components/offline/index.ts";
import { Screen } from "@fm/ui/notes-app";
import { NotesHome, NotesPlaceholder } from "@fm/ui/notes";
import { SortSheet, useIsDesktop, useShell } from "../_layout.tsx";

export default function NotebookScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const notebookId = id ?? "";
  const desktop = useIsDesktop();
  const shell = useShell();
  const [sorting, setSorting] = useState(false);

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
      { icon: "sort-ascending", label: t("list.sort"), onPress: () => setSorting(true), testID: "home-sort" },
    ],
  });
  const capture = useQuickCapture(notebookId, shell.openCapture, notebook ? notebook.ownerUserId : null);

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
      <SortSheet visible={sorting} onClose={() => setSorting(false)} />
      <CaptureSheet
        visible={shell.captureVisible}
        onClose={shell.closeCapture}
        notebooks={shell.notebooks}
        defaultNotebookId={notebookId}
      />
    </Screen>
  );
}
