import { appWidgetRuntimeFactory } from "./runtime.ts";
import { createWidgetClientsProvider } from "./session.ts";
import { publishSnapshot, redrawWidgets } from "./store.ts";

export {
  appWidgetRuntimeFactory,
  type AppWidgetExtra,
  type AppWidgetRuntimeDeps,
  type AppWidgetRuntimeOptions,
} from "./runtime.ts";

export const createAppWidgetRuntime = appWidgetRuntimeFactory({
  createClientsProvider: createWidgetClientsProvider,
  publish: publishSnapshot,
  redraw: redrawWidgets,
});
