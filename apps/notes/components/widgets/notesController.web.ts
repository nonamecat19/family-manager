import type { WidgetController } from "@fm/widgets";

export const notesWidgetController: WidgetController = {
  widgetIds: [],
  refresh: async () => "ok",
  refreshAll: async () => undefined,
  act: async () => "ok",
  signOut: async () => undefined,
  invalidate: () => undefined,
};
