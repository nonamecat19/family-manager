import assert from "node:assert/strict";
import { test } from "node:test";

import { membersFamilyId, membersState } from "./members.ts";

test("the family id comes from the token when it has one", () => {
  assert.equal(membersFamilyId("fam-token", "fam-loaded"), "fam-token");
});

test("a token without a family claim falls back to the loaded family", () => {
  assert.equal(membersFamilyId("", "fam-loaded"), "fam-loaded");
  assert.equal(membersFamilyId(undefined, "fam-loaded"), "fam-loaded");
});

test("no family id anywhere gives an empty id", () => {
  assert.equal(membersFamilyId(undefined, undefined), "");
});

test("members already in the cache are ready even without a family id", () => {
  assert.equal(membersState({ familyId: "", familyPending: false, membersPending: false, membersFailed: false }), "ready");
});

test("a failed members query is shown as failed", () => {
  assert.equal(membersState({ familyId: "fam", familyPending: false, membersPending: false, membersFailed: true }), "failed");
});

test("members load while their query runs", () => {
  assert.equal(membersState({ familyId: "fam", familyPending: false, membersPending: true, membersFailed: false }), "loading");
});

test("members wait for the family while it loads", () => {
  assert.equal(membersState({ familyId: "", familyPending: true, membersPending: true, membersFailed: false }), "loading");
});

test("no family id after the family has loaded is shown as missing, not as loading", () => {
  assert.equal(membersState({ familyId: "", familyPending: false, membersPending: true, membersFailed: false }), "missingFamily");
});
