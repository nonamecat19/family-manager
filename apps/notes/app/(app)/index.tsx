import { useRouter } from "expo-router";

import { useHomeFeed } from "../../components/home/useHomeFeed.ts";
import { useQuickCapture } from "../../components/home/useQuickCapture.ts";
import { useI18n } from "../../components/i18n/index.ts";
import { useCaptureSheet } from "../../components/offline/useCaptureSheet.ts";
import { useIsDesktop, useShell } from "../../components/shell/context.ts";
import { useSortSheet } from "../../components/shell/useNoteList.ts";
import { ActionSheet, Screen } from "@fm/ui/notes-app";
import { CaptureSheet, NotesHome, NotesPlaceholder } from "@fm/ui/notes";

export default function NotesScreen() {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const sort = useSortSheet();
  const feed = useHomeFeed({
    title: t("tabs.notes"),
    enabled: !desktop,
    sort: shell.sort,
    actions: [
      { icon: "sort-ascending", label: t("list.sort"), onPress: sort.open, testID: "home-sort" },
      { icon: "archive", label: t("rail.archive"), onPress: () => router.push("/(app)/archive"), testID: "home-archive" },
    ],
  });
  const capture = useQuickCapture("", shell.openCapture);
  const sheet = useCaptureSheet({ visible: shell.captureVisible, onClose: shell.closeCapture, notebooks: shell.notebooks, defaultNotebookId: "" });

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
