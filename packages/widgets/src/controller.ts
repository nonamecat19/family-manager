import {
  refreshWidget,
  runWidgetAction,
  type ClientsProvider,
  type WidgetOutcome,
} from "./actions.ts";
import { signedOutSnapshot, type SnapshotJson, type WidgetSnapshot } from "./snapshot.ts";
import type { Clients } from "@fm/api";

export type WidgetLoader = (
  clients: Clients,
  widgetIds: readonly string[],
) => Promise<Record<string, SnapshotJson>>;

export interface WidgetControllerOptions {
  widgetIds: readonly string[];
  getClients: ClientsProvider;
  load: WidgetLoader;
  publish: (snapshot: WidgetSnapshot) => Promise<void> | void;
  now?: () => Date;
}

export interface WidgetController {
  widgetIds: readonly string[];
  refresh(widgetId: string): Promise<WidgetOutcome>;
  refreshAll(getClients?: ClientsProvider): Promise<void>;
  act(widgetId: string, perform: (clients: Clients) => Promise<unknown>): Promise<WidgetOutcome>;
  signOut(): Promise<void>;
}

function once<T>(factory: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | null = null;
  return () => (value ??= factory());
}

export function createWidgetController(options: WidgetControllerOptions): WidgetController {
  const { widgetIds, publish, now } = options;

  function pick(data: Record<string, SnapshotJson>, widgetId: string): SnapshotJson {
    return data[widgetId] ?? null;
  }

  function run(widgetId: string, getClients: ClientsProvider, load: WidgetLoader) {
    return {
      widgetId,
      getClients,
      publish,
      now,
      build: async (clients: Clients) => pick(await load(clients, widgetIds), widgetId),
    };
  }

  return {
    widgetIds,

    refresh(widgetId) {
      return refreshWidget(run(widgetId, options.getClients, options.load));
    },

    async refreshAll(getClients = options.getClients) {
      const clientsOnce = once(getClients);
      let loaded: Promise<Record<string, SnapshotJson>> | null = null;
      const load: WidgetLoader = (clients, ids) => (loaded ??= options.load(clients, ids));
      for (const widgetId of widgetIds) {
        await refreshWidget(run(widgetId, clientsOnce, load));
      }
    },

    act(widgetId, perform) {
      return runWidgetAction({ ...run(widgetId, options.getClients, options.load), perform });
    },

    async signOut() {
      const at = now?.() ?? new Date();
      for (const widgetId of widgetIds) {
        try {
          await publish(signedOutSnapshot(widgetId, at));
        } catch {
          continue;
        }
      }
    },
  };
}
