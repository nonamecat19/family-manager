import { appExtra } from "@fm/api/app-extra";
import { subscribeSavedLocale } from "@fm/i18n";
import { createAppWidgetRuntime } from "@fm/widgets/runtime";
import Constants from "expo-constants";

import { tasksWidgetIds } from "./declarations.ts";
import { loadTasksWidgets } from "./snapshot.ts";

export const tasksWidgetController = createAppWidgetRuntime({
  widgetIds: tasksWidgetIds,
  load: loadTasksWidgets,
  defaultBaseUrl: "http://localhost:8088",
  extra: appExtra(Constants.expoConfig?.extra, "http://localhost:8088"),
  subscribeLocale: subscribeSavedLocale,
});
