import { useNotes } from "@fm/api";
import type { NoteListPanelProps, NoteListProps } from "@fm/ui/notes";
import { usePathname, useRouter } from "expo-router";

import { useI18n, type Translate } from "../i18n/index.ts";
import { useSyncStatus } from "../offline/index.ts";
import { filtersFor, useShell, type ListView } from "./context.ts";
import { useNoteList, useSortSheet, type SortSheet } from "./useNoteList.ts";

function headingFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("rail.sharedWithMe");
  if (view === "starred") return t("rail.starred");
  if (view === "recent") return t("rail.recent");
  if (view === "archive") return t("rail.archive");
  return t("list.title");
}

export function emptyTitleFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("list.emptySharedTitle");
  if (view === "archive") return t("list.emptyArchiveTitle");
  return t("list.emptyTitle");
}

export function emptyBodyFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("list.emptySharedBody");
  if (view === "archive") return t("list.emptyArchiveBody");
  return t("list.emptyBody");
}

export interface ListPane {
  panel: Omit<NoteListPanelProps, "children">;
  list: NoteListProps;
  sort: SortSheet;
}

export function useListPane(): ListPane {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const notes = useNotes(filtersFor(shell.view, shell.notebookId, shell.sort));
  const selectedId = pathname.startsWith("/note/") ? pathname.slice("/note/".length) : "";
  const rows = notes.data ?? [];
  const status = useSyncStatus();
  const sort = useSortSheet();

  const notebook = shell.notebooks.find((n) => n.id === shell.notebookId);
  const title = shell.view === "notebook" ? (notebook?.name ?? t("list.title")) : headingFor(shell.view, t);

  const list = useNoteList({
    notes: rows,
    loading: notes.isPending,
    onEndReached: () => {
      if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
    },
    loadingMore: notes.isFetchingNextPage,
    density: shell.density,
    selectedId,
    onOpen: (id) => router.push(`/(app)/note/${id}`),
    emptyTitle: emptyTitleFor(shell.view, t),
    emptyBody: emptyBodyFor(shell.view, t),
    onNewNote: () => shell.newNote(),
  });

  return {
    panel: {
      title,
      countLabel: notes.hasNextPage ? "" : t("list.noteCount", { count: rows.length }),
      sortLabel: t("list.sort"),
      densityLabel: t("list.density"),
      filterLabel: t("list.filter"),
      density: shell.density,
      onSort: sort.open,
      onDensity: () => shell.setDensity(shell.density === "dense" ? "cards" : "dense"),
      onFilter: shell.openPalette,
      status: status ? { label: status.label, tone: status.tone, onPress: status.press } : undefined,
    },
    list,
    sort,
  };
}
