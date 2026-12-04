import { subscribeSavedLocale } from "@fm/i18n";
import {
  createWidgetClientsProvider,
  createWidgetController,
  publishSnapshot,
  redrawWidgets,
} from "@fm/widgets";
import Constants from "expo-constants";

import { notesWidgetIds } from "./declarations.ts";
import { loadNotesWidgets } from "./snapshot.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

export const notesWidgetController = createWidgetController({
  widgetIds: notesWidgetIds,
  getClients: createWidgetClientsProvider({
    baseUrl: extra?.apiBaseUrl ?? "http://localhost:8085",
    serviceUrls: extra?.serviceUrls,
  }),
  load: loadNotesWidgets,
  publish: publishSnapshot,
  redraw: () => redrawWidgets(notesWidgetIds),
});

subscribeSavedLocale(() => {
  void redrawWidgets(notesWidgetIds).catch(() => undefined);
});
