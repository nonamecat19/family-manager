import { defineWidgetRefreshTask } from "@fm/widgets";

import { notesWidgetController } from "./runtime.ts";
import { registerNotesWidgets } from "./taskHandler.tsx";

registerNotesWidgets();
defineWidgetRefreshTask(() => notesWidgetController.refreshAll());
