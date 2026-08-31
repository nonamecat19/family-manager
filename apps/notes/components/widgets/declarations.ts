import { declareWidgets, type WidgetSet } from "@fm/widgets";

import config from "./widgets.json";

export const notesWidgets = declareWidgets(config as WidgetSet);

export const notesWidgetIds = notesWidgets.widgets.map((widget) => widget.id);

export function noteLink(noteId: string): string {
  return `${notesWidgets.scheme}://note/${encodeURIComponent(noteId)}`;
}
