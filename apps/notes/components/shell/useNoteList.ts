import type { Note } from "@fm/sdk/notes/v1/notes_pb";
import type { ActionSheetItem } from "@fm/ui/notes-app";
import type { NoteListProps, NoteListRow } from "@fm/ui/notes";
import { useMemo, useState } from "react";

import { bucket, useDates, useI18n, type Translate } from "../i18n/index.ts";
import { buildListRows } from "../listRows.ts";
import type { QueuedNote } from "../offline/index.ts";
import { useMemberDirectory } from "../share/members.ts";
import { firstName, SORT_OPTIONS, useShell } from "./context.ts";

interface RecencyGroup {
  label: string;
  notes: Note[];
}

function groupByRecency(notes: readonly Note[], t: Translate): RecencyGroup[] {
  const now = Date.now();
  const buckets: Record<string, Note[]> = { today: [], week: [], older: [] };
  for (const note of notes) buckets[bucket(note.updatedAt, now)]?.push(note);
  return [
    { label: t("list.today"), notes: buckets.today ?? [] },
    { label: t("list.thisWeek"), notes: buckets.week ?? [] },
    { label: t("list.older"), notes: buckets.older ?? [] },
  ].filter((group) => group.notes.length > 0);
}

export interface NoteListInput {
  notes: readonly Note[];
  loading: boolean;
  density: "cards" | "dense";
  onOpen: (noteId: string) => void;
  emptyTitle: string;
  emptyBody: string;
  selectedId?: string;
  onNewNote?: () => void;
  queued?: readonly QueuedNote[];
  onEndReached?: () => void;
  loadingMore?: boolean;
}

export function useNoteList({
  notes,
  loading,
  density,
  onOpen,
  emptyTitle,
  emptyBody,
  selectedId = "",
  onNewNote,
  queued = [],
  onEndReached,
  loadingMore = false,
}: NoteListInput): NoteListProps {
  const { t } = useI18n();
  const { relative, stamp } = useDates();
  const { nameOf } = useMemberDirectory();

  const rows = useMemo<NoteListRow[]>(
    () =>
      buildListRows(queued, groupByRecency(notes, t), density === "dense").map((row): NoteListRow => {
        if (row.kind === "queued") return { kind: "queued", key: row.key, title: row.item.title || t("common.untitled") };
        if (row.kind === "header") return row;
        const note = row.note;
        const editor = nameOf(note.lastEditedByUserId);
        return {
          kind: "note",
          key: row.key,
          note: {
            id: note.id,
            title: note.title || t("common.untitled"),
            preview: note.preview,
            starred: note.starred,
            shared: note.shared,
            editor: editor || undefined,
            meta: editor !== "" ? t("note.editedBy", { who: firstName(editor), when: relative(note.updatedAt) }) : relative(note.updatedAt),
            stamp: stamp(note.updatedAt),
            tasks: note.taskTotal > 0 ? `${note.taskDone}/${note.taskTotal}` : undefined,
          },
        };
      }),
    [queued, notes, t, density, nameOf, relative, stamp],
  );

  return {
    rows,
    density,
    loading,
    notSyncedLabel: t("list.notSynced"),
    emptyTitle,
    emptyBody,
    emptyAction: onNewNote ? { label: t("list.newNote"), onPress: onNewNote } : undefined,
    onOpen,
    selectedId,
    loadingMore,
    onEndReached,
  };
}

export interface SortSheet {
  open: () => void;
  visible: boolean;
  title: string;
  actions: ActionSheetItem[];
  onClose: () => void;
}

export function useSortSheet(): SortSheet {
  const { t } = useI18n();
  const shell = useShell();
  const [visible, setVisible] = useState(false);
  return {
    open: () => setVisible(true),
    visible,
    title: t("list.sortBy"),
    onClose: () => setVisible(false),
    actions: SORT_OPTIONS.map((option) => ({
      key: String(option.sort),
      label: t(option.labelKey),
      selected: shell.sort === option.sort,
      onPress: () => shell.setSort(option.sort),
    })),
  };
}
