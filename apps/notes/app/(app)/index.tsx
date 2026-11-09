import { useNotes } from "@fm/api";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.ts";
import { CaptureSheet, useCaptureQueue, useSyncStatus } from "../../components/offline/index.ts";
import { EmptyState, Screen } from "@fm/ui/notes-app";
import { StatusStrip } from "@fm/ui/notes";
import {
  CaptureFab,
  MobileListHeader,
  NoteListBody,
  filtersFor,
  useIsDesktop,
  useShell,
} from "./_layout.tsx";

export default function NotesScreen() {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const queue = useCaptureQueue();
  const notes = useNotes(filtersFor(shell.view, shell.notebookId, shell.sort));
  const rows = notes.data ?? [];
  const status = useSyncStatus();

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
      <MobileListHeader title={t("list.title")} count={rows.length} archiveLink />
      {status ? <StatusStrip label={status.label} tone={status.tone} onPress={status.press} /> : null}
      <NoteListBody
        notes={rows}
        loading={notes.isPending}
        onEndReached={() => {
          if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
        }}
        loadingMore={notes.isFetchingNextPage}
        density={shell.density}
        queued={queue.queued}
        onOpen={(id) => router.push(`/(app)/note/${id}`)}
        emptyTitle={t("list.emptyTitle")}
        emptyBody={t("list.emptyBody")}
        onNewNote={shell.openCapture}
      />
      {queue.queued.length > 0 ? (
        <Text className="px-5 py-1.5 font-fig text-11 text-neutral-600">
          {t("capture.queued", { count: queue.queued.length })}
        </Text>
      ) : null}
      <CaptureFab />
      <CaptureSheet
        visible={shell.captureVisible}
        onClose={shell.closeCapture}
        notebooks={shell.notebooks}
        defaultNotebookId={shell.notebookId}
      />
    </Screen>
  );
}
