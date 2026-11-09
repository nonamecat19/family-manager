import { useNotes } from "@fm/api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";

import { useI18n } from "../../../components/i18n/index.ts";
import { EmptyState, Screen } from "@fm/ui/notes-app";
import { CaptureSheet } from "../../../components/offline/index.ts";
import {
  CaptureFab,
  MobileListHeader,
  NoteListBody,
  filtersFor,
  useIsDesktop,
  useShell,
} from "../_layout.tsx";

export default function NotebookScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const notebookId = id ?? "";
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const notes = useNotes(filtersFor("notebook", notebookId, shell.sort), {
    enabled: notebookId !== "",
  });

  const { select } = shell;
  useEffect(() => {
    if (notebookId !== "") select("notebook", notebookId);
  }, [notebookId, select]);

  const notebook = shell.notebooks.find((n) => n.id === notebookId);

  if (desktop) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <EmptyState
          title={t("list.pickANote")}
          body={t("list.pickANoteBody")}
          action={{ label: t("list.newNote"), onPress: () => shell.newNote() }}
        />
      </View>
    );
  }

  return (
    <Screen>
      <MobileListHeader
        title={notebook?.name ?? t("list.title")}
        count={notes.data?.length ?? 0}
      />
      <NoteListBody
        notes={notes.data ?? []}
        loading={notes.isPending}
        onEndReached={() => {
          if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
        }}
        loadingMore={notes.isFetchingNextPage}
        density={shell.density}
        onOpen={(noteId) => router.push(`/(app)/note/${noteId}`)}
        emptyTitle={t("list.emptyTitle")}
        emptyBody={t("list.emptyBody")}
        onNewNote={shell.openCapture}
      />
      <CaptureFab />
      <CaptureSheet
        visible={shell.captureVisible}
        onClose={shell.closeCapture}
        notebooks={shell.notebooks}
        defaultNotebookId={notebookId}
      />
    </Screen>
  );
}
