import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "@fm/api";

import { createWidgetController } from "./controller.ts";
import type { WidgetSnapshot } from "./snapshot.ts";

const clients = {} as Clients;

function setup(getClients: () => Promise<Clients | null> = async () => clients) {
  const published: WidgetSnapshot[] = [];
  const counts = { clients: 0, load: 0 };
  const controller = createWidgetController({
    widgetIds: ["a", "b"],
    getClients: () => {
      counts.clients++;
      return getClients();
    },
    load: async () => {
      counts.load++;
      return { a: 1, b: 2 };
    },
    publish: (snapshot) => {
      published.push(snapshot);
    },
  });
  return { controller, published, counts };
}

test("refreshAll acquires one session and loads once for every widget", async () => {
  const { controller, published, counts } = setup();
  await controller.refreshAll();
  assert.equal(counts.clients, 1);
  assert.equal(counts.load, 1);
  assert.deepEqual(
    published.map((s) => [s.widgetId, s.state, s.data]),
    [["a", "ok", 1], ["b", "ok", 2]],
  );
});

test("refreshAll without a session publishes signed out everywhere", async () => {
  const { controller, published, counts } = setup(async () => null);
  await controller.refreshAll();
  assert.equal(counts.clients, 1);
  assert.deepEqual(published.map((s) => s.state), ["signedOut", "signedOut"]);
});

test("signOut replaces every snapshot with one that carries no data", async () => {
  const { controller, published } = setup();
  await controller.signOut();
  assert.deepEqual(
    published.map((s) => [s.widgetId, s.state, s.data]),
    [["a", "signedOut", null], ["b", "signedOut", null]],
  );
});

test("act performs and then republishes the widget", async () => {
  const { controller, published } = setup();
  let performed = 0;
  const outcome = await controller.act("b", async () => {
    performed++;
  });
  assert.equal(outcome, "ok");
  assert.equal(performed, 1);
  assert.equal(published.at(-1)?.data, 2);
});

test("a refresh that was in flight at sign-out cannot republish data", async () => {
  const published: WidgetSnapshot[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = createWidgetController({
    widgetIds: ["a", "b"],
    getClients: async () => clients,
    load: async () => {
      await gate;
      return { a: 1, b: 2 };
    },
    publish: (snapshot) => {
      published.push(snapshot);
    },
  });
  const refreshing = controller.refreshAll();
  await controller.signOut();
  release();
  await refreshing;
  assert.deepEqual(published.map((s) => s.state), ["signedOut", "signedOut"]);
});

test("a run that finds no session signs every widget out", async () => {
  for (const attempt of ["refresh", "act"] as const) {
    const { controller, published } = setup(async () => null);
    await (attempt === "refresh" ? controller.refresh("a") : controller.act("a", async () => {}));
    assert.deepEqual(new Set(published.map((s) => `${s.widgetId} ${s.state}`)), new Set(["a signedOut", "b signedOut"]));
  }
});

test("a session that cannot be refreshed leaves the other widgets alone", async () => {
  const { controller, published } = setup(async () => {
    throw new Error("offline");
  });
  assert.equal(await controller.refresh("a"), "error");
  assert.deepEqual(published.map((s) => `${s.widgetId} ${s.state}`), ["a error"]);
});

test("signing out stops when a new session starts", async () => {
  const published: string[] = [];
  const controller = createWidgetController({
    widgetIds: ["a", "b"],
    getClients: async () => clients,
    load: async () => ({}),
    publish: (snapshot) => {
      published.push(snapshot.widgetId);
      controller.invalidate();
    },
  });
  await controller.signOut();
  assert.deepEqual(published, ["a"]);
});

test("invalidate redraws at once and survives a failing redraw", () => {
  let redraws = 0;
  const controller = createWidgetController({
    widgetIds: ["a"],
    getClients: async () => null,
    load: async () => ({}),
    publish: () => {},
    redraw: async () => {
      redraws++;
      throw new Error("no widget host");
    },
  });
  controller.invalidate();
  assert.equal(redraws, 1);
});

test("invalidate drops publishes from runs that started before it", async () => {
  const { controller, published } = setup();
  const refreshing = controller.refreshAll();
  controller.invalidate();
  await refreshing;
  assert.deepEqual(published, []);
});
