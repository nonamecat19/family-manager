import { TITLE_FIELD, useNoteSync, type NoteSyncState, type NoteSyncView } from "@fm/api";
import type { Block, Note } from "@fm/sdk/notes/v1/notes_pb";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { NO_BLOCK, ensureBlocks } from "./blocks.ts";

export type SaveState = NoteSyncState;

export interface NoteDraft {
  title: string;
  blocks: Block[];
  state: SaveState;
  focused: number;
  blockKey: (block: Block) => string;
  focus: (index: number) => void;
  setTitle: (title: string) => void;
  setBlocks: (next: Block[]) => void;
  flush: () => void;
  save: () => Promise<void>;
  jump: NoteSyncView["jump"];
  rejected: boolean;
  unstored: boolean;
}

const noSubscription = () => () => {};
const noView = () => null;

export function useNoteDraft(note: Note | null | undefined, canEdit: boolean): NoteDraft {
  const sync = useNoteSync(note);
  const view = useSyncExternalStore<NoteSyncView | null>(
    sync?.subscribe ?? noSubscription,
    sync?.view ?? noView,
    noView,
  );
  const stored = useMemo(() => ensureBlocks(note?.blocks ?? []), [note?.blocks]);
  const blocks = view?.blocks ?? stored;

  const blockKey = useCallback((block: Block) => sync?.keyOf(block.id) ?? block.id, [sync]);
  const focused =
    view?.focusKey == null ? NO_BLOCK : blocks.findIndex((block) => blockKey(block) === view.focusKey);

  const focus = useCallback(
    (index: number) => {
      if (!sync) return;
      sync.focus(index === NO_BLOCK ? TITLE_FIELD : (sync.view().blocks[index]?.id ?? null));
    },
    [sync],
  );
  const setTitle = useCallback(
    (next: string) => {
      if (canEdit) sync?.setTitle(next);
    },
    [canEdit, sync],
  );
  const setBlocks = useCallback(
    (next: Block[]) => {
      if (canEdit) sync?.setBlocks(next);
    },
    [canEdit, sync],
  );
  const save = useCallback(() => sync?.drain() ?? Promise.resolve(), [sync]);
  const flush = useCallback(() => void sync?.flush(), [sync]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") flush();
    });
    return () => subscription.remove();
  }, [flush]);

  return {
    jump: view?.jump ?? null,
    rejected: view?.rejected != null,
    unstored: view?.unstored ?? false,
    title: view?.title ?? note?.title ?? "",
    blocks,
    state: view?.state ?? "clean",
    focused,
    blockKey,
    focus,
    setTitle,
    setBlocks,
    flush,
    save,
  };
}
