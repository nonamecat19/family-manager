import { useNotes } from "@fm/api";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";

import { useI18n } from "../../components/i18n/index.ts";
import { EmptyState, RoundButton, Screen } from "@fm/ui/notes-app";
import {
  MobileListHeader,
  NoteListBody,
  filtersFor,
  useIsDesktop,
  useShell,
} from "./_layout.tsx";

export default function ArchiveScreen() {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const notes = useNotes(filtersFor("archive", "", shell.sort));
  const rows = notes.data ?? [];

  const { select } = shell;
  useEffect(() => {
    if (desktop) select("archive");
  }, [desktop, select]);

  if (desktop) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <EmptyState
          title={t("list.pickANote")}
          body={t("list.pickANoteBody")}
        />
      </View>
    );
  }

  return (
    <Screen>
      <View className="flex-row items-center px-lg pt-1.5">
        <RoundButton icon="back" label={t("common.back")} onPress={() => router.back()} />
      </View>
      <MobileListHeader title={t("rail.archive")} count={rows.length} />
      <NoteListBody
        notes={rows}
        loading={notes.isPending}
        onEndReached={() => {
          if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
        }}
        loadingMore={notes.isFetchingNextPage}
        density={shell.density}
        onOpen={(id) => router.push(`/(app)/note/${id}`)}
        emptyTitle={t("list.emptyArchiveTitle")}
        emptyBody={t("list.emptyArchiveBody")}
      />
    </Screen>
  );
}
