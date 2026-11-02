import { defineWidgetRefreshTask } from "@fm/widgets";

import { tasksWidgetController } from "./runtime.ts";
import { registerTasksWidgets } from "./taskHandler.ts";

registerTasksWidgets();
defineWidgetRefreshTask(() => tasksWidgetController.refreshAll());
