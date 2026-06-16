import { useRouter } from "expo-router";
import { useState } from "react";

import { useHomeFeed } from "../../components/home/useHomeFeed.ts";
import { useQuickCapture } from "../../components/home/useQuickCapture.ts";
import { useI18n } from "../../components/i18n/index.ts";
import { CaptureSheet } from "../../components/offline/index.ts";
import { Screen } from "@fm/ui/notes-app";
import { NotesHome, NotesPlaceholder } from "@fm/ui/notes";
import { SortSheet, useIsDesktop, useShell } from "./_layout.tsx";

export default function NotesScreen() {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const [sorting, setSorting] = useState(false);
  const feed = useHomeFeed({
    title: t("tabs.notes"),
    enabled: !desktop,
    sort: shell.sort,
    actions: [
      { icon: "sort-ascending", label: t("list.sort"), onPress: () => setSorting(true), testID: "home-sort" },
      { icon: "archive", label: t("rail.archive"), onPress: () => router.push("/(app)/archive"), testID: "home-archive" },
    ],
  });
  const capture = useQuickCapture("", shell.openCapture);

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
        defaultNotebookId=""
      />
    </Screen>
  );
}
