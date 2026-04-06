import { TITLE_LIMIT, useCreateNote, useNotebooks } from "@fm/api";
import { NoteSort } from "@fm/sdk/notes/v1/notes_pb";
import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";

import { makeBlock } from "../editor/blocks.ts";
import { useI18n } from "../i18n/index.ts";
import { useSeedLocale } from "../i18n/useSeedLocale.ts";
import { newNoteTitle, splitTitle } from "../newNote.ts";
import { useCaptureQueue, useOffline } from "../offline/index.ts";
import type { SidePanel } from "../panes.ts";
import { useIsDesktop, type ListView, type ShellValue } from "./context.ts";
import { useCaptureShortcut, useDesktopShortcuts } from "./useDesktopShortcuts.ts";

function dialogOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector('[aria-modal="true"]') !== null;
}

export interface ShellState {
  value: ShellValue;
  desktop: boolean;
  palette: { visible: boolean; close: () => void; createTitled: (typed: string) => Promise<void> };
  shortcuts: { visible: boolean; close: () => void };
}

export function useShellState(bare: boolean): ShellState {
  const { t } = useI18n();
  const seedLocale = useSeedLocale();
  const desktop = useIsDesktop();
  const router = useRouter();
  const createNote = useCreateNote();

  const [view, setView] = useState<ListView>("all");
  const [notebookId, setNotebookId] = useState("");
  const [paletteVisible, setPaletteVisible] = useState(false);
  const [captureVisible, setCaptureVisible] = useState(false);
  const [density, setDensity] = useState<"cards" | "dense">("cards");
  const [sort, setSort] = useState<NoteSort>(NoteSort.UPDATED);
  const [showArchivedNotebooks, setShowArchivedNotebooks] = useState(false);
  const [focus, setFocus] = useState(false);
  const [panel, setPanel] = useState<SidePanel>("none");
  const [shortcutsVisible, setShortcutsVisible] = useState(false);
  const pathname = usePathname();
  const onNote = pathname.startsWith("/note/");

  const notebooks = useNotebooks(showArchivedNotebooks, seedLocale);

  const select = useCallback((next: ListView, id = "") => {
    setView(next);
    setNotebookId(id);
    setShowArchivedNotebooks((current) => next === "archive" || (next === "notebook" && current));
  }, []);

  const [freshNoteId, setFreshNoteId] = useState("");
  const settleFreshNote = useCallback(() => setFreshNoteId(""), []);

  const newNote = useCallback(
    (title = "") => {
      createNote.mutate(
        { notebookId, title: newNoteTitle(title, t("common.untitled")), blocks: [makeBlock()] },
        {
          onSuccess: (note) => {
            if (!note) return;
            if (desktop) setFreshNoteId(note.id);
            router.push(`/(app)/note/${note.id}`);
          },
        },
      );
    },
    [createNote, desktop, notebookId, router, t],
  );

  const captures = useCaptureQueue();
  const offline = useOffline();
  const createTitled = async (typed: string) => {
    const { title, rest } = splitTitle(typed, TITLE_LIMIT);
    const blocks = [makeBlock({ text: rest })];
    if (!offline || offline.snapshot().broken) {
      const note = await createNote.mutateAsync({ notebookId, title, blocks });
      if (note) router.push(`/(app)/note/${note.id}`);
      return;
    }
    const clientId = await captures.capture({ notebookId, title, blocks });
    void captures.flush().then(() => {
      const id = offline.created.get(clientId);
      if (id) router.push(`/(app)/note/${id}`);
    });
  };

  const openPalette = useCallback(() => setPaletteVisible(true), []);
  const openCapture = useCallback(() => setCaptureVisible(true), []);
  const closeCapture = useCallback(() => setCaptureVisible(false), []);
  const openShortcuts = useCallback(() => setShortcutsVisible(true), []);

  useEffect(() => {
    if (!onNote) setFocus(false);
  }, [onNote]);

  useDesktopShortcuts({
    onPalette: openPalette,
    onNewNote: () => {
      if (!dialogOpen()) newNote();
    },
    onFocus: () => {
      if (desktop && onNote) setFocus((on) => !on);
    },
    onShortcuts: () => {
      if (desktop && !bare) setShortcutsVisible(true);
    },
    onLeaveFocus: () => {
      if (!(focus && desktop && onNote) || dialogOpen()) return false;
      setFocus(false);
      return true;
    },
  });
  useCaptureShortcut(() => router.navigate("/(app)/capture"));
  const inFocus = focus && desktop && onNote;

  const value = useMemo<ShellValue>(
    () => ({
      view,
      notebookId,
      select,
      openPalette,
      openCapture,
      closeCapture,
      captureVisible,
      newNote,
      density,
      setDensity,
      sort,
      setSort,
      notebooks: notebooks.data ?? [],
      focus: inFocus,
      setFocus,
      panel,
      setPanel,
      openShortcuts,
      freshNoteId,
      settleFreshNote,
    }),
    [view, notebookId, select, openPalette, openCapture, closeCapture, captureVisible, newNote, density, sort, notebooks.data, inFocus, panel, openShortcuts, freshNoteId, settleFreshNote],
  );

  return {
    value,
    desktop,
    palette: { visible: paletteVisible && !bare, close: () => setPaletteVisible(false), createTitled },
    shortcuts: { visible: shortcutsVisible, close: () => setShortcutsVisible(false) },
  };
}
