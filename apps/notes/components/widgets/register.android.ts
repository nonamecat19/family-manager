import { defineWidgetRefreshTask } from "@fm/widgets";

import { notesWidgetController } from "./runtime.ts";
import { registerNotesWidgets } from "./taskHandler.ts";

registerNotesWidgets();
defineWidgetRefreshTask(() => notesWidgetController.refreshAll());
