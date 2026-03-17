import { toISODate, widgetLogTemplate } from "@fm/api";
import { registerAndroidWidgets } from "@fm/widgets/android";

import { LOG_TEMPLATE_ACTION, renderFinanceWidget } from "./android.tsx";
import { financeWidgetController } from "./runtime.ts";

export function registerFinanceWidgets(): void {
  registerAndroidWidgets({
    controller: financeWidgetController,
    render: renderFinanceWidget,
    actions: {
      [LOG_TEMPLATE_ACTION]: async ({ templateId }, widgetId) => {
        if (!templateId) return;
        const outcome = await financeWidgetController.act(widgetId, (clients) =>
          widgetLogTemplate(clients, { templateId, occurredOn: toISODate(new Date()) }),
        );
        if (outcome === "ok") await financeWidgetController.refreshAll();
      },
    },
  });
}
