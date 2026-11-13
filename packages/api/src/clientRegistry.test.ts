import assert from "node:assert/strict";
import { test } from "node:test";

import { createClients, isServiceRegistered } from "./client.ts";

const options = { baseUrl: "http://localhost:8080", getAccessToken: async () => null };

test("core clients exist without any registration", () => {
  const clients = createClients(options);
  for (const name of ["auth", "family", "notes", "notifications", "tasks"] as const) {
    assert.equal(typeof clients[name], "object", name);
  }
});

test("an unregistered optional client fails loudly on use, not on creation", () => {
  assert.equal(isServiceRegistered("finance"), false);
  const clients = createClients(options);
  assert.throws(() => clients.finance, /finance client is not registered/);
  assert.throws(() => clients.capture, /capture client is not registered/);
  assert.throws(() => clients.recipes, /recipes client is not registered/);
});

test("clients created before registration resolve once the service is registered", async () => {
  const early = createClients(options);
  await import("./services/index.ts");
  assert.equal(typeof early.finance.listAccounts, "function");
  assert.equal(early.finance, early.finance);
  const late = createClients(options);
  assert.deepEqual(Object.keys(late).sort(), ["auth", "capture", "family", "finance", "notes", "notifications", "recipes", "tasks"]);
  assert.equal(typeof late.capture.listSuggestions, "function");
  assert.equal(typeof late.recipes.getRecipe, "function");
});
