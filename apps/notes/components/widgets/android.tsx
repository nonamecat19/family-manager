import { buildTile, readSnapshot, type SnapshotJson, type TileButton, type TileContent } from "@fm/widgets";
import { Tile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { strings } from "../i18n/strings.ts";
import { noteLink, notesWidgets } from "./declarations.ts";
import type { NotesTileData } from "./snapshot.ts";

export const NEW_NOTE_ACTION = "FM_NEW_NOTE";

const TITLES: Record<string, string> = {
  NotesRecent: strings.widgets.recentNotesTitle,
  NotesStarred: strings.widgets.starredNotesTitle,
  NotesNew: strings.widgets.newNoteTitle,
};

function content(widgetId: string, data: NotesTileData): TileContent | null {
  if (widgetId === "NotesNew") {
    return { rows: [{ key: "new", title: strings.widgets.newNoteDescription }] };
  }
  return {
    rows: data.notes.map((note) => ({
      key: note.id,
      title: note.title || note.preview || strings.widgets.newNoteTitle,
      detail: note.title ? note.preview || undefined : undefined,
      uri: noteLink(note.id),
    })),
  };
}

export async function renderNotesWidget(widgetId: string, info: WidgetInfo) {
  const buttons: TileButton[] =
    widgetId === "NotesNew"
      ? [{ label: strings.widgets.newNoteAction, action: NEW_NOTE_ACTION }]
      : [];
  const model = buildTile({
    title: TITLES[widgetId] ?? widgetId,
    uri: `${notesWidgets.scheme}://`,
    snapshot: readSnapshot(widgetId),
    labels: {
      signIn: strings.widgets.signIn,
      errorTitle: strings.widgets.errorTitle,
      retry: strings.widgets.retry,
      emptyTitle: strings.widgets.emptyTitle,
      emptyBody: strings.widgets.emptyBody,
      updatedAt: strings.widgets.updatedAt,
    },
    buttons,
    content: (data: SnapshotJson) => content(widgetId, data as unknown as NotesTileData),
  });
  return <Tile model={model} height={info.height} />;
}
