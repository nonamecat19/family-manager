import type { NoteSnapshotItem } from "@fm/api";
import type { ChecklistWidgetSnapshot } from "@fm/api/note-widgets";
import type { SnapshotJson, TileContent } from "@fm/widgets";

import type { headlessI18n } from "../i18n/index.ts";

export type WidgetTranslate = Awaited<ReturnType<typeof headlessI18n>>["t"];

interface NotesTileData {
  notes: Pick<NoteSnapshotItem, "id" | "title" | "preview">[];
}

interface ChecklistTileData {
  list: ChecklistWidgetSnapshot | null;
}

export interface ContentOptions {
  widgetId: string;
  data: SnapshotJson;
  owner: string;
  hidden: boolean;
  link: (noteId: string) => string;
  t: WidgetTranslate;
}

export const TICK_ACTION = "FM_TICK_ITEM";

export function withoutText(list: ChecklistWidgetSnapshot | null): ChecklistWidgetSnapshot | null {
  return list && { noteId: "", title: "", done: list.done, total: list.total, items: [] };
}

export function tileContent({ widgetId, data, owner, hidden, link, t }: ContentOptions): TileContent | null {
  if (widgetId === "NotesNew") {
    return { rows: [{ key: "new", title: t("widgets.newNoteDescription") }] };
  }
  const concealed = { key: "hidden", title: t("widgets.hidden") };
  if (widgetId === "NotesChecklist") {
    const { list } = data as unknown as ChecklistTileData;
    if (!list) return null;
    if (hidden || list.items.length === 0) {
      return {
        heading: t("widgets.checklistProgress", { done: list.done, total: list.total }),
        rows: [concealed],
      };
    }
    return {
      rows: list.items.map((item) => ({
        key: item.id,
        title: `${item.done ? "☑" : "☐"} ${item.text}`,
        uri: link(list.noteId),
        button: item.canTick
          ? {
              label: t(item.done ? "widgets.untick" : "widgets.tick"),
              action: TICK_ACTION,
              data: { owner, noteId: list.noteId, blockId: item.id, done: item.done ? "0" : "1" },
            }
          : undefined,
      })),
    };
  }
  if (hidden) return { rows: [concealed] };
  return {
    rows: (data as unknown as NotesTileData).notes.map((note) => ({
      key: note.id,
      title: note.title || note.preview || t("widgets.newNoteTitle"),
      detail: note.title ? note.preview || undefined : undefined,
      uri: link(note.id),
    })),
  };
}

export function tileTitle(widgetId: string, data: SnapshotJson, hidden: boolean, t: WidgetTranslate): string {
  if (widgetId === "NotesRecent") return t("widgets.recentNotesTitle");
  if (widgetId === "NotesStarred") return t("widgets.starredNotesTitle");
  if (widgetId === "NotesNew") return t("widgets.newNoteTitle");
  const title = hidden ? "" : (data as unknown as ChecklistTileData | null)?.list?.title;
  return title || t("widgets.checklistTitle");
}
