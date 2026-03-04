import { useNotes } from "@fm/api";
import { useRouter } from "expo-router";
import { useEffect } from "react";

import { useI18n } from "../../components/i18n/index.ts";
import { filtersFor, SORT_OPTIONS, useIsDesktop, useShell } from "../../components/shell/context.ts";
import { useNoteList, useSortSheet } from "../../components/shell/useNoteList.ts";
import { ActionSheet, Box, Chip, ListHeader, RoundButton, Screen } from "@fm/ui/notes-app";
import { NoteList, NotesPlaceholder } from "@fm/ui/notes";

export default function ArchiveScreen() {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const shell = useShell();
  const router = useRouter();
  const notes = useNotes(filtersFor("archive", "", shell.sort));
  const rows = notes.data ?? [];
  const sort = useSortSheet();
  const list = useNoteList({
    notes: rows,
    loading: notes.isPending,
    onEndReached: () => {
      if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
    },
    loadingMore: notes.isFetchingNextPage,
    density: shell.density,
    onOpen: (id) => router.push(`/(app)/note/${id}`),
    emptyTitle: t("list.emptyArchiveTitle"),
    emptyBody: t("list.emptyArchiveBody"),
  });

  const { select } = shell;
  useEffect(() => {
    if (desktop) select("archive");
  }, [desktop, select]);

  if (desktop) return <NotesPlaceholder title={t("list.pickANote")} body={t("list.pickANoteBody")} />;

  const sortKey = SORT_OPTIONS.find((option) => option.sort === shell.sort)?.labelKey ?? "list.sortUpdated";

  return (
    <Screen>
      <Box paddingX="lg">
        <RoundButton icon="back" label={t("common.back")} onPress={() => router.back()} />
      </Box>
      <ListHeader
        title={t("rail.archive")}
        count={rows.length}
        actions={
          <>
            <Chip label={t(sortKey)} onPress={sort.open} active tone="accent2" />
            <Chip
              label={shell.density === "dense" ? t("list.dense") : t("list.cards")}
              onPress={() => shell.setDensity(shell.density === "dense" ? "cards" : "dense")}
              active
              tone="accent2"
            />
          </>
        }
      />
      <NoteList {...list} />
      <ActionSheet visible={sort.visible} title={sort.title} actions={sort.actions} onClose={sort.onClose} testID="action" />
    </Screen>
  );
}
