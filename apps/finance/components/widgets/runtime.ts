import { subscribeSavedLocale } from "@fm/i18n";
import {
  createWidgetClientsProvider,
  createWidgetController,
  publishSnapshot,
  redrawWidgets,
} from "@fm/widgets";
import Constants from "expo-constants";

import { financeWidgetIds } from "./declarations.ts";
import { loadFinanceWidgets } from "./snapshot.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

export const financeWidgetController = createWidgetController({
  widgetIds: financeWidgetIds,
  getClients: createWidgetClientsProvider({
    baseUrl: extra?.apiBaseUrl ?? "http://localhost:8083",
    serviceUrls: extra?.serviceUrls,
  }),
  load: loadFinanceWidgets,
  publish: publishSnapshot,
});

subscribeSavedLocale(() => {
  void redrawWidgets(financeWidgetIds).catch(() => undefined);
});
