import { widgetCompleteTask } from "@fm/api";
import { registerAndroidWidgets } from "@fm/widgets/android";

import { COMPLETE_TASK_ACTION, renderTasksWidget } from "./android.tsx";
import { tasksWidgetController } from "./runtime.ts";

export function registerTasksWidgets(): void {
  registerAndroidWidgets({
    controller: tasksWidgetController,
    render: renderTasksWidget,
    actions: {
      [COMPLETE_TASK_ACTION]: async ({ taskId }, widgetId) => {
        if (!taskId) return;
        await tasksWidgetController.act(widgetId, (clients) => widgetCompleteTask(clients, taskId));
      },
    },
  });
}
