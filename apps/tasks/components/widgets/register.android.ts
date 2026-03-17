import { defineWidgetRefreshTask } from "@fm/widgets";

import { tasksWidgetController } from "./runtime.ts";
import { registerTasksWidgets } from "./taskHandler.tsx";

registerTasksWidgets();
defineWidgetRefreshTask(() => tasksWidgetController.refreshAll());
