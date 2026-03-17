import { defineWidgetRefreshTask } from "@fm/widgets";

import { recipesWidgetController } from "./runtime.ts";
import { registerRecipesWidgets } from "./taskHandler.tsx";

registerRecipesWidgets();
defineWidgetRefreshTask(() => recipesWidgetController.refreshAll());
