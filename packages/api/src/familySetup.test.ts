import assert from "node:assert/strict";
import { test } from "node:test";

import { setUpFamily, type FamilySetupActions } from "./familySetup.ts";

function actions(fail: Partial<Record<"create" | "timezone" | string, Error>> = {}) {
  const calls: string[] = [];
  const run: FamilySetupActions = {
    create: async () => {
      calls.push("create");
      if (fail.create) throw fail.create;
      return "fam-1";
    },
    setTimezone: async () => {
      calls.push("timezone");
      if (fail.timezone) throw fail.timezone;
    },
    invite: async (familyId, email) => {
      calls.push(`invite ${familyId} ${email}`);
      if (fail[email]) throw fail[email];
    },
  };
  return { run, calls };
}

test("a family is created, its timezone set and everyone invited", async () => {
  const { run, calls } = actions();
  const result = await setUpFamily(run, ["a@x.test", "b@x.test"]);
  assert.deepEqual(result, { familyId: "fam-1", failed: null, invited: ["a@x.test", "b@x.test"] });
  assert.deepEqual(calls, ["create", "timezone", "invite fam-1 a@x.test", "invite fam-1 b@x.test"]);
});

test("a failed create is reported as the create step", async () => {
  const boom = new Error("create");
  const { run, calls } = actions({ create: boom });
  const result = await setUpFamily(run, ["a@x.test"]);
  assert.deepEqual(result, { familyId: "", failed: { step: "create", error: boom }, invited: [] });
  assert.deepEqual(calls, ["create"]);
});

test("a timezone failure after the family exists keeps the family id and names the timezone step", async () => {
  const boom = new Error("timezone");
  const { run, calls } = actions({ timezone: boom });
  const result = await setUpFamily(run, ["a@x.test"]);
  assert.deepEqual(result, { familyId: "fam-1", failed: { step: "timezone", error: boom }, invited: [] });
  assert.deepEqual(calls, ["create", "timezone"]);
});

test("a retry with the created family does not create a second one", async () => {
  const { run, calls } = actions();
  const result = await setUpFamily(run, ["a@x.test"], "fam-1");
  assert.deepEqual(result, { familyId: "fam-1", failed: null, invited: ["a@x.test"] });
  assert.deepEqual(calls, ["timezone", "invite fam-1 a@x.test"]);
});

test("an invite failure keeps the invites already sent", async () => {
  const boom = new Error("invite");
  const { run } = actions({ "b@x.test": boom });
  const result = await setUpFamily(run, ["a@x.test", "b@x.test", "c@x.test"]);
  assert.deepEqual(result, { familyId: "fam-1", failed: { step: "invite", error: boom }, invited: ["a@x.test"] });
});
