import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "@fm/api";

import {
  isUnauthenticated,
  refreshWidget,
  runWidgetAction,
  type WidgetRunOptions,
} from "./actions.ts";
import type { WidgetSnapshot } from "./snapshot.ts";

const NOW = new Date("2026-12-06T10:00:00.000Z");
const clients = {} as Clients;

function harness(overrides: Partial<WidgetRunOptions> = {}) {
  const published: WidgetSnapshot[] = [];
  const options: WidgetRunOptions = {
    widgetId: "w1",
    getClients: async () => clients,
    build: async () => ({ rows: 1 }),
    publish: (snapshot) => {
      published.push(snapshot);
    },
    now: () => NOW,
    ...overrides,
  };
  return { options, published };
}

test("refresh publishes ok data", async () => {
  const { options, published } = harness();
  assert.equal(await refreshWidget(options), "ok");
  assert.equal(published.length, 1);
  assert.equal(published[0]?.state, "ok");
  assert.deepEqual(published[0]?.data, { rows: 1 });
});

test("a missing session publishes signedOut", async () => {
  const { options, published } = harness({ getClients: async () => null });
  assert.equal(await refreshWidget(options), "signedOut");
  assert.equal(published[0]?.state, "signedOut");
  assert.equal(published[0]?.data, null);
});

test("an unauthenticated read publishes signedOut", async () => {
  const { options, published } = harness({
    build: async () => {
      throw Object.assign(new Error("no"), { code: 16 });
    },
  });
  assert.equal(await refreshWidget(options), "signedOut");
  assert.equal(published[0]?.state, "signedOut");
});

test("a failed read publishes error", async () => {
  const { options, published } = harness({
    build: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(await refreshWidget(options), "error");
  assert.equal(published[0]?.state, "error");
});

test("a session provider that throws publishes error", async () => {
  const { options, published } = harness({
    getClients: async () => {
      throw new Error("store unavailable");
    },
  });
  assert.equal(await refreshWidget(options), "error");
  assert.equal(published[0]?.state, "error");
});

test("a successful action performs once, then republishes", async () => {
  const { options, published } = harness();
  let calls = 0;
  const outcome = await runWidgetAction({
    ...options,
    perform: async () => {
      calls++;
    },
  });
  assert.equal(outcome, "ok");
  assert.equal(calls, 1);
  assert.equal(published.length, 1);
  assert.equal(published[0]?.state, "ok");
});

test("a failed action shows error with no retry", async () => {
  const { options, published } = harness();
  let calls = 0;
  const outcome = await runWidgetAction({
    ...options,
    perform: async () => {
      calls++;
      throw new Error("rpc failed");
    },
  });
  assert.equal(outcome, "error");
  assert.equal(calls, 1);
  assert.equal(published.length, 1);
  assert.equal(published[0]?.state, "error");
});

test("an expired session during an action shows signedOut", async () => {
  const { options, published } = harness();
  const outcome = await runWidgetAction({
    ...options,
    perform: async () => {
      throw Object.assign(new Error("expired"), { code: 16 });
    },
  });
  assert.equal(outcome, "signedOut");
  assert.equal(published[0]?.state, "signedOut");
});

test("an action without a session never calls the rpc", async () => {
  const { options, published } = harness({ getClients: async () => null });
  let calls = 0;
  const outcome = await runWidgetAction({
    ...options,
    perform: async () => {
      calls++;
    },
  });
  assert.equal(outcome, "signedOut");
  assert.equal(calls, 0);
  assert.equal(published[0]?.state, "signedOut");
});

test("a rebuild failure after a successful action keeps the old snapshot", async () => {
  const { options, published } = harness({
    build: async () => {
      throw new Error("list failed");
    },
  });
  const outcome = await runWidgetAction({
    ...options,
    perform: async () => undefined,
  });
  assert.equal(outcome, "ok");
  assert.equal(published.length, 0);
});

test("a publish failure does not turn into an outcome failure", async () => {
  const { options } = harness({
    publish: () => {
      throw new Error("store down");
    },
  });
  assert.equal(await refreshWidget(options), "ok");
});

test("isUnauthenticated recognises code 16 only", () => {
  assert.equal(isUnauthenticated({ code: 16 }), true);
  assert.equal(isUnauthenticated({ code: 13 }), false);
  assert.equal(isUnauthenticated(null), false);
  assert.equal(isUnauthenticated("x"), false);
});
