import { defineWidgetRefreshTask } from "@fm/widgets";
import { Platform } from "react-native";

import { recipesWidgetController } from "./runtime.ts";

if (Platform.OS === "ios") {
  defineWidgetRefreshTask(() => recipesWidgetController.refreshAll());
}
