import type { NoteListFilters } from "@fm/api";
import { NoteSort, type Notebook } from "@fm/sdk/notes/v1/notes_pb";
import { usePathname } from "expo-router";
import { createContext, useContext } from "react";
import { useWindowDimensions } from "react-native";

import type { TranslationKey } from "../i18n/index.ts";
import { compactToolbar, DESKTOP_MIN_WIDTH, fitPanes, type PaneFit, type SidePanel } from "../panes.ts";

export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return width >= DESKTOP_MIN_WIDTH;
}

export function usePaneFit(): PaneFit & { compactToolbar: boolean } {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const shell = useContext(ShellContext);
  const fit = fitPanes(width, pathname.startsWith("/note/"), shell?.focus ?? false, shell?.panel ?? "none");
  return { ...fit, compactToolbar: compactToolbar(width, fit) };
}

export type ListView = "all" | "shared" | "recent" | "starred" | "archive" | "notebook";

export interface ShellValue {
  view: ListView;
  notebookId: string;
  select: (view: ListView, notebookId?: string) => void;
  openPalette: () => void;
  openCapture: () => void;
  newNote: (title?: string) => void;
  density: "cards" | "dense";
  setDensity: (density: "cards" | "dense") => void;
  sort: NoteSort;
  setSort: (sort: NoteSort) => void;
  captureVisible: boolean;
  closeCapture: () => void;
  notebooks: readonly Notebook[];
  focus: boolean;
  setFocus: (focus: boolean) => void;
  panel: SidePanel;
  setPanel: (panel: SidePanel) => void;
  openShortcuts: () => void;
  freshNoteId: string;
  settleFreshNote: () => void;
}

export const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell used outside the (app) shell");
  return value;
}

export function filtersFor(view: ListView, notebookId: string, sort: NoteSort = NoteSort.UPDATED): NoteListFilters {
  switch (view) {
    case "shared":
      return { sharedOnly: true, sort };
    case "starred":
      return { starredOnly: true, sort };
    case "recent":
      return { sort: NoteSort.UPDATED, pageSize: 20 };
    case "archive":
      return { archivedOnly: true, sort };
    case "notebook":
      return { notebookId, sort };
    default:
      return { sort };
  }
}

export const SORT_OPTIONS: readonly { sort: NoteSort; labelKey: TranslationKey }[] = [
  { sort: NoteSort.UPDATED, labelKey: "list.sortUpdated" },
  { sort: NoteSort.CREATED, labelKey: "list.sortCreated" },
  { sort: NoteSort.TITLE, labelKey: "list.sortTitle" },
];

export function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}

export { DESKTOP_MIN_WIDTH, PANE, type PaneFit, type SidePanel } from "../panes.ts";
