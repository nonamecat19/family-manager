import { declareWidgets, type WidgetSet } from "@fm/widgets";

import config from "./widgets.json";

export const tasksWidgets = declareWidgets(config as WidgetSet);

export const tasksWidgetIds = tasksWidgets.widgets.map((widget) => widget.id);

export function taskLink(taskId: string): string {
  return `${tasksWidgets.scheme}://tasks/${encodeURIComponent(taskId)}`;
}
