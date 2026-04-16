import { appExtra } from "@fm/api/app-extra";
import { subscribeSavedLocale } from "@fm/i18n";
import { createAppWidgetRuntime } from "@fm/widgets/runtime";
import Constants from "expo-constants";

import { recipesWidgetIds } from "./declarations.ts";
import { loadRecipesWidgets } from "./snapshot.ts";

export const recipesWidgetController = createAppWidgetRuntime({
  widgetIds: recipesWidgetIds,
  load: loadRecipesWidgets,
  defaultBaseUrl: "http://localhost:8084",
  extra: appExtra(Constants.expoConfig?.extra, "http://localhost:8084"),
  subscribeLocale: subscribeSavedLocale,
});
