export * from "./declare.ts";
export * from "./snapshot.ts";
export * from "./store.ts";
export * from "./actions.ts";
export * from "./session.ts";
export * from "./mutationRefresh.ts";
export * from "./refresh";
export * from "./tile.ts";
export * from "./controller.ts";
export * from "./useWidgetSync.ts";
export {
  appWidgetRuntimeFactory,
  type AppWidgetExtra,
  type AppWidgetRuntimeDeps,
  type AppWidgetRuntimeOptions,
} from "./runtime.ts";

import { appWidgetRuntimeFactory } from "./runtime.ts";
import { createWidgetClientsProvider } from "./session.ts";
import { publishSnapshot, redrawWidgets } from "./store.ts";

export const createAppWidgetRuntime = appWidgetRuntimeFactory({
  createClientsProvider: createWidgetClientsProvider,
  publish: publishSnapshot,
  redraw: redrawWidgets,
});
