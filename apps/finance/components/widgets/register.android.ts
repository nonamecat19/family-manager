import { defineWidgetRefreshTask } from "@fm/widgets";

import { financeWidgetController } from "./runtime.ts";
import { registerFinanceWidgets } from "./taskHandler.ts";

registerFinanceWidgets();
defineWidgetRefreshTask(() => financeWidgetController.refreshAll());
