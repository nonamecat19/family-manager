import { defineWidgetRefreshTask } from "@fm/widgets";

import { recipesWidgetController } from "./runtime.ts";
import { registerRecipesWidgets } from "./taskHandler.ts";

registerRecipesWidgets();
defineWidgetRefreshTask(() => recipesWidgetController.refreshAll());
