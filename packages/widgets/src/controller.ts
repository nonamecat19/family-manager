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
  redraw?: () => Promise<void>;
  now?: () => Date;
}

export interface WidgetController {
  widgetIds: readonly string[];
  refresh(widgetId: string): Promise<WidgetOutcome>;
  refreshAll(getClients?: ClientsProvider): Promise<void>;
  act(widgetId: string, perform: (clients: Clients) => Promise<unknown>): Promise<WidgetOutcome>;
  signOut(): Promise<void>;
  invalidate(): void;
}

function once<T>(factory: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | null = null;
  return () => (value ??= factory());
}

export function createWidgetController(options: WidgetControllerOptions): WidgetController {
  const { widgetIds, now } = options;
  let epoch = 0;

  function guardedPublish() {
    const startedAt = epoch;
    return async (snapshot: WidgetSnapshot) => {
      if (startedAt === epoch) await options.publish(snapshot);
    };
  }

  function pick(data: Record<string, SnapshotJson>, widgetId: string): SnapshotJson {
    return data[widgetId] ?? null;
  }

  function run(
    widgetId: string,
    getClients: ClientsProvider,
    load: WidgetLoader,
    publish = guardedPublish(),
  ) {
    return {
      widgetId,
      getClients,
      publish,
      now,
      build: async (clients: Clients) => pick(await load(clients, widgetIds), widgetId),
    };
  }

  async function signOut(): Promise<void> {
    epoch++;
    const at = now?.() ?? new Date();
    for (const widgetId of widgetIds) {
      try {
        await options.publish(signedOutSnapshot(widgetId, at));
      } catch {
        continue;
      }
    }
  }

  async function redraw(): Promise<void> {
    try {
      await options.redraw?.();
    } catch {
      return;
    }
  }

  async function redrawWithoutSession(attempt: () => Promise<WidgetOutcome>): Promise<WidgetOutcome> {
    const outcome = await attempt();
    if (outcome === "signedOut") await redraw();
    return outcome;
  }

  return {
    widgetIds,
    signOut,

    refresh(widgetId) {
      return redrawWithoutSession(() => refreshWidget(run(widgetId, options.getClients, options.load)));
    },

    async refreshAll(getClients = options.getClients) {
      const clientsOnce = once(getClients);
      let loaded: Promise<Record<string, SnapshotJson>> | null = null;
      const load: WidgetLoader = (clients, ids) => (loaded ??= options.load(clients, ids));
      const publish = guardedPublish();
      for (const widgetId of widgetIds) {
        await refreshWidget(run(widgetId, clientsOnce, load, publish));
      }
    },

    act(widgetId, perform) {
      return redrawWithoutSession(() =>
        runWidgetAction({ ...run(widgetId, options.getClients, options.load), perform }),
      );
    },

    invalidate() {
      epoch++;
      void redraw();
    },
  };
}
