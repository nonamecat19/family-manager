import { defineWidgetRefreshTask } from "@fm/widgets";
import { Platform } from "react-native";

import { tasksWidgetController } from "./runtime.ts";

if (Platform.OS === "ios") {
  defineWidgetRefreshTask(() => tasksWidgetController.refreshAll());
}
