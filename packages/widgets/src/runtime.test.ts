import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "@fm/api";

import type { ClientsProvider } from "./actions.ts";
import { createWidgetController } from "./controller.ts";
import { appWidgetRuntimeFactory } from "./runtime.ts";
import type { WidgetSnapshot } from "./snapshot.ts";

const clients = {} as Clients;

function deps(redrawFails = false) {
  const providers: { baseUrl: string; serviceUrls?: Record<string, string> }[] = [];
  const published: WidgetSnapshot[] = [];
  const redrawn: (readonly string[])[] = [];
  const createAppWidgetRuntime = appWidgetRuntimeFactory({
    createClientsProvider: (options) => {
      providers.push(options);
      return async () => clients;
    },
    publish: (snapshot) => {
      published.push(snapshot);
    },
    redraw: async (ids) => {
      redrawn.push(ids);
      if (redrawFails) throw new Error("no widget host");
    },
  });
  return { createAppWidgetRuntime, providers, published, redrawn };
}

function locale() {
  const listeners: (() => void)[] = [];
  return {
    subscribe: (listener: () => void) => {
      listeners.push(listener);
      return () => undefined;
    },
    change: () => listeners.forEach((listener) => listener()),
    listeners,
  };
}

const load = async () => ({ a: 1, b: 2 });

test("the session uses the extra's base URL and service table", () => {
  const { createAppWidgetRuntime, providers } = deps();
  const serviceUrls = { auth: "https://auth.test" };
  createAppWidgetRuntime({
    widgetIds: ["a"],
    load,
    defaultBaseUrl: "http://localhost:8083",
    extra: { apiBaseUrl: "https://api.test", serviceUrls },
    subscribeLocale: locale().subscribe,
  });
  assert.equal(providers.length, 1);
  assert.equal(providers[0]!.baseUrl, "https://api.test");
  assert.equal(providers[0]!.serviceUrls, serviceUrls);
});

test("without an extra the app's localhost default is used", () => {
  const { createAppWidgetRuntime, providers } = deps();
  createAppWidgetRuntime({ widgetIds: ["a"], load, defaultBaseUrl: "http://localhost:8084", extra: undefined, subscribeLocale: locale().subscribe });
  createAppWidgetRuntime({ widgetIds: ["a"], load, defaultBaseUrl: "http://localhost:8088", extra: {}, subscribeLocale: locale().subscribe });
  assert.deepEqual(
    providers.map((p) => [p.baseUrl, p.serviceUrls]),
    [
      ["http://localhost:8084", undefined],
      ["http://localhost:8088", undefined],
    ],
  );
});

async function publishedBy(controller: ReturnType<typeof createWidgetController>, published: WidgetSnapshot[]) {
  await controller.refreshAll();
  await controller.signOut();
  return published.map((s) => [s.widgetId, s.state, s.data]);
}

test("the runtime controller behaves like the one the app runtimes build by hand", async () => {
  const made = deps();
  const runtime = made.createAppWidgetRuntime({ widgetIds: ["a", "b"], load, defaultBaseUrl: "http://x", subscribeLocale: locale().subscribe });

  const handPublished: WidgetSnapshot[] = [];
  const getClients: ClientsProvider = async () => clients;
  const byHand = createWidgetController({
    widgetIds: ["a", "b"],
    getClients,
    load,
    publish: (snapshot) => {
      handPublished.push(snapshot);
    },
  });

  assert.deepEqual(runtime.widgetIds, ["a", "b"]);
  assert.deepEqual(await publishedBy(runtime, made.published), await publishedBy(byHand, handPublished));
});

test("a saved locale change redraws the app's widgets", () => {
  const { createAppWidgetRuntime, redrawn } = deps();
  const saved = locale();
  createAppWidgetRuntime({ widgetIds: ["a", "b"], load, defaultBaseUrl: "http://x", subscribeLocale: saved.subscribe });
  assert.equal(saved.listeners.length, 1);
  assert.deepEqual(redrawn, []);
  saved.change();
  assert.deepEqual(redrawn, [["a", "b"]]);
});

test("a failed redraw after a locale change is swallowed", async () => {
  const { createAppWidgetRuntime, redrawn } = deps(true);
  const saved = locale();
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  createAppWidgetRuntime({ widgetIds: ["a"], load, defaultBaseUrl: "http://x", subscribeLocale: saved.subscribe });
  saved.change();
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off("unhandledRejection", onUnhandled);
  assert.deepEqual(redrawn, [["a"]]);
  assert.deepEqual(unhandled, []);
});

test("the controller publishes nothing and does not redraw at creation", () => {
  const { createAppWidgetRuntime, published, redrawn } = deps();
  createAppWidgetRuntime({ widgetIds: ["a"], load, defaultBaseUrl: "http://x", subscribeLocale: locale().subscribe });
  assert.deepEqual(published, []);
  assert.deepEqual(redrawn, []);
});
