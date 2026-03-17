import { defineWidgetRefreshTask } from "@fm/widgets";
import { Platform } from "react-native";

import { financeWidgetController } from "./runtime.ts";

if (Platform.OS === "ios") {
  defineWidgetRefreshTask(() => financeWidgetController.refreshAll());
}
