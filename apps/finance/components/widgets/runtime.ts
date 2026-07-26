import { appExtra } from "@fm/api/app-extra";
import { subscribeSavedLocale } from "@fm/i18n";
import { createAppWidgetRuntime } from "@fm/widgets/runtime";
import Constants from "expo-constants";

import { financeWidgetIds } from "./declarations.ts";
import { loadFinanceWidgets } from "./snapshot.ts";

export const financeWidgetController = createAppWidgetRuntime({
  widgetIds: financeWidgetIds,
  load: loadFinanceWidgets,
  defaultBaseUrl: "http://localhost:8083",
  extra: appExtra(Constants.expoConfig?.extra, "http://localhost:8083"),
  subscribeLocale: subscribeSavedLocale,
});
