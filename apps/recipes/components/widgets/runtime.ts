import { subscribeSavedLocale } from "@fm/i18n";
import {
  createWidgetClientsProvider,
  createWidgetController,
  publishSnapshot,
  redrawWidgets,
} from "@fm/widgets";
import Constants from "expo-constants";

import { recipesWidgetIds } from "./declarations.ts";
import { loadRecipesWidgets } from "./snapshot.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

export const recipesWidgetController = createWidgetController({
  widgetIds: recipesWidgetIds,
  getClients: createWidgetClientsProvider({
    baseUrl: extra?.apiBaseUrl ?? "http://localhost:8084",
    serviceUrls: extra?.serviceUrls,
  }),
  load: loadRecipesWidgets,
  publish: publishSnapshot,
});

subscribeSavedLocale(() => {
  void redrawWidgets(recipesWidgetIds).catch(() => undefined);
});
