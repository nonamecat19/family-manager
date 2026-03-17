import { defineWidgetRefreshTask } from "@fm/widgets";
import { Platform } from "react-native";

import { notesWidgetController } from "./runtime.ts";

if (Platform.OS === "ios") {
  defineWidgetRefreshTask(() => notesWidgetController.refreshAll());
}
