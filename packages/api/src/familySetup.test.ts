import assert from "node:assert/strict";
import { test } from "node:test";

import { setUpFamily, type FamilySetupActions } from "./familySetup.ts";

function actions(fail: Record<string, Error> = {}, id = "fam-1") {
  const calls: string[] = [];
  const run: FamilySetupActions = {
    create: async () => {
      calls.push("create");
      if (fail.create) throw fail.create;
      return id;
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
  assert.deepEqual(result, { familyId: "fam-1", timezoneSet: true, failed: null, invited: ["a@x.test", "b@x.test"] });
  assert.deepEqual(calls, ["create", "timezone", "invite fam-1 a@x.test", "invite fam-1 b@x.test"]);
});

test("a failed create is reported as the create step", async () => {
  const boom = new Error("create");
  const { run, calls } = actions({ create: boom });
  const result = await setUpFamily(run, ["a@x.test"]);
  assert.deepEqual(result, { familyId: "", timezoneSet: false, failed: { step: "create", error: boom }, invited: [] });
  assert.deepEqual(calls, ["create"]);
});

test("a created family without an id is a failed create", async () => {
  const { run, calls } = actions({}, "");
  const result = await setUpFamily(run, ["a@x.test"]);
  assert.equal(result.failed?.step, "create");
  assert.deepEqual(calls, ["create"]);
});

test("a timezone failure after the family exists keeps the family id and names the timezone step", async () => {
  const boom = new Error("timezone");
  const { run, calls } = actions({ timezone: boom });
  const result = await setUpFamily(run, ["a@x.test"]);
  assert.deepEqual(result, { familyId: "fam-1", timezoneSet: false, failed: { step: "timezone", error: boom }, invited: [] });
  assert.deepEqual(calls, ["create", "timezone"]);
});

test("a retry with the created family does not create a second one", async () => {
  const { run, calls } = actions();
  const result = await setUpFamily(run, ["a@x.test"], { familyId: "fam-1", timezoneSet: false });
  assert.deepEqual(result, { familyId: "fam-1", timezoneSet: true, failed: null, invited: ["a@x.test"] });
  assert.deepEqual(calls, ["timezone", "invite fam-1 a@x.test"]);
});

test("a retry after the timezone was set only sends the invitations", async () => {
  const { run, calls } = actions();
  await setUpFamily(run, ["b@x.test"], { familyId: "fam-1", timezoneSet: true });
  assert.deepEqual(calls, ["invite fam-1 b@x.test"]);
});

test("an invite failure names the address and keeps the invites already sent", async () => {
  const boom = new Error("invite");
  const { run } = actions({ "b@x.test": boom });
  const result = await setUpFamily(run, ["a@x.test", "b@x.test", "c@x.test"]);
  assert.deepEqual(result, {
    familyId: "fam-1",
    timezoneSet: true,
    failed: { step: "invite", error: boom, email: "b@x.test" },
    invited: ["a@x.test"],
  });
});
