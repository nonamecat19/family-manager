import { defineWidgetRefreshTask } from "@fm/widgets";

import { financeWidgetController } from "./runtime.ts";
import { registerFinanceWidgets } from "./taskHandler.tsx";

registerFinanceWidgets();
defineWidgetRefreshTask(() => financeWidgetController.refreshAll());
