import type { ClientsProvider } from "./actions.ts";
import { createWidgetController, type WidgetController, type WidgetLoader } from "./controller.ts";
import type { WidgetSnapshot } from "./snapshot.ts";

export interface AppWidgetExtra {
  apiBaseUrl?: string;
  serviceUrls?: Record<string, string>;
}

export interface AppWidgetRuntimeOptions {
  widgetIds: readonly string[];
  load: WidgetLoader;
  defaultBaseUrl: string;
  extra?: AppWidgetExtra | null;
  subscribeLocale?: (listener: () => void) => unknown;
}

export interface AppWidgetRuntimeDeps {
  createClientsProvider: (options: { baseUrl: string; serviceUrls?: Record<string, string> }) => ClientsProvider;
  publish: (snapshot: WidgetSnapshot) => Promise<void> | void;
  redraw: (widgetIds: readonly string[]) => Promise<void>;
}

export function appWidgetRuntimeFactory(deps: AppWidgetRuntimeDeps) {
  return function createAppWidgetRuntime({
    widgetIds,
    load,
    defaultBaseUrl,
    extra,
    subscribeLocale,
  }: AppWidgetRuntimeOptions): WidgetController {
    const controller = createWidgetController({
      widgetIds,
      getClients: deps.createClientsProvider({
        baseUrl: extra?.apiBaseUrl ?? defaultBaseUrl,
        serviceUrls: extra?.serviceUrls,
      }),
      load,
      publish: deps.publish,
    });

    subscribeLocale?.(() => {
      void deps.redraw(widgetIds).catch(() => undefined);
    });

    return controller;
  };
}
