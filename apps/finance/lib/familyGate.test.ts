import assert from "node:assert/strict";
import { test } from "node:test";

import { familyGateScreen, type GateKey } from "./familyGate.ts";

const t = (key: GateKey, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);

function actions() {
  const calls: string[] = [];
  return { calls, createHousehold: () => calls.push("create"), retry: () => calls.push("retry") };
}

test("a ready family draws no gate and lets the tabs through", () => {
  assert.equal(familyGateScreen("ready", null, t, actions()), null);
});

test("loading draws the app name and the preparing line with no action", () => {
  assert.deepEqual(familyGateScreen("loading", null, t, actions()), { title: "gate.appName", body: "gate.preparing" });
});

test("no family offers to create a household", () => {
  const spy = actions();
  const screen = familyGateScreen("noFamily", null, t, spy);
  assert.equal(screen?.title, "gate.noHouseholdTitle");
  assert.equal(screen?.body, "gate.noHouseholdBody");
  assert.equal(screen?.actionTitle, "gate.createHousehold");
  screen?.onAction?.();
  assert.deepEqual(spy.calls, ["create"]);
});

test("an error shows the message, the reference and a retry", () => {
  const spy = actions();
  const screen = familyGateScreen("error", { message: "Could not load", reference: "7f3a", retryable: true }, t, spy);
  assert.equal(screen?.title, "gate.errorTitle");
  assert.equal(screen?.body, "Could not load");
  assert.equal(screen?.reference, 'common.errorReference:{"ref":"7f3a"}');
  assert.equal(screen?.actionTitle, "common.tryAgain");
  screen?.onAction?.();
  assert.deepEqual(spy.calls, ["retry"]);
});

test("an error without a reference shows none", () => {
  const screen = familyGateScreen("error", { message: "Offline", retryable: true }, t, actions());
  assert.equal(screen?.reference, undefined);
});
