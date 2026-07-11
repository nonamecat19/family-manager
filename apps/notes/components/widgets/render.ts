import { buildTile, readSnapshot, type SnapshotJson, type TileButton, type TileContent } from "@fm/widgets";
import { renderTile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { headlessI18n } from "../i18n/index.ts";
import { noteLink, notesWidgets } from "./declarations.ts";
import type { NotesTileData } from "./snapshot.ts";

type WidgetTranslate = Awaited<ReturnType<typeof headlessI18n>>["t"];
type WidgetKey = Parameters<WidgetTranslate>[0];

export const NEW_NOTE_ACTION = "FM_NEW_NOTE";

const TITLES: Record<string, WidgetKey> = {
  NotesRecent: "widgets.recentNotesTitle",
  NotesStarred: "widgets.starredNotesTitle",
  NotesNew: "widgets.newNoteTitle",
};

function content(widgetId: string, data: NotesTileData, t: WidgetTranslate): TileContent | null {
  if (widgetId === "NotesNew") {
    return { rows: [{ key: "new", title: t("widgets.newNoteDescription") }] };
  }
  return {
    rows: data.notes.map((note) => ({
      key: note.id,
      title: note.title || note.preview || t("widgets.newNoteTitle"),
      detail: note.title ? note.preview || undefined : undefined,
      uri: noteLink(note.id),
    })),
  };
}

export async function renderNotesWidget(widgetId: string, info: WidgetInfo) {
  const { t } = await headlessI18n();
  const titleKey = TITLES[widgetId];
  const buttons: TileButton[] =
    widgetId === "NotesNew"
      ? [{ label: t("widgets.newNoteAction"), action: NEW_NOTE_ACTION }]
      : [];
  const model = buildTile({
    title: titleKey ? t(titleKey) : widgetId,
    uri: `${notesWidgets.scheme}://`,
    snapshot: readSnapshot(widgetId),
    labels: {
      signIn: t("widgets.signIn"),
      errorTitle: t("widgets.errorTitle"),
      retry: t("widgets.retry"),
      emptyTitle: t("widgets.emptyTitle"),
      emptyBody: t("widgets.emptyBody"),
      updatedAt: (when) => t("widgets.updatedAt", { when }),
    },
    buttons,
    content: (data: SnapshotJson) => content(widgetId, data as unknown as NotesTileData, t),
  });
  return renderTile(model, info);
}
