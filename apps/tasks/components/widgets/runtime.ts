import {
  createWidgetClientsProvider,
  createWidgetController,
  publishSnapshot,
} from "@fm/widgets";
import Constants from "expo-constants";

import { tasksWidgetIds } from "./declarations.ts";
import { loadTasksWidgets } from "./snapshot.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

export const tasksWidgetController = createWidgetController({
  widgetIds: tasksWidgetIds,
  getClients: createWidgetClientsProvider({
    baseUrl: extra?.apiBaseUrl ?? "http://localhost:8088",
    serviceUrls: extra?.serviceUrls,
  }),
  load: loadTasksWidgets,
  publish: publishSnapshot,
});
