import assert from "node:assert/strict";
import { test } from "node:test";

import { audienceOf, changeAudience, widensAudience } from "./sharing.ts";

const family = { id: "f", subject: 2 };
const bob = { id: "b", subject: 1 };

test("the audience follows the widest share", () => {
  assert.equal(audienceOf([]), "me");
  assert.equal(audienceOf([bob]), "people");
  assert.equal(audienceOf([bob, family]), "family");
});

test("only me removes every share", () => {
  assert.deepEqual(changeAudience([bob, family], "me"), { grantFamily: false, revoke: ["b", "f"] });
});

test("choosing people removes only the family share", () => {
  assert.deepEqual(changeAudience([bob, family], "people"), { grantFamily: false, revoke: ["f"] });
});

test("sharing with the family takes nothing away from anyone", () => {
  assert.deepEqual(changeAudience([bob], "family"), { grantFamily: true, revoke: [] });
  assert.deepEqual(changeAudience([family], "family"), { grantFamily: false, revoke: [] });
});

test("a notebook widens the audience when it adds a person or raises their access", () => {
  const person = (memberUserId: string, permission: number) => ({ subject: 1, memberUserId, permission });
  const everyone = (permission: number) => ({ subject: 2, memberUserId: "", permission });
  assert.equal(widensAudience([everyone(1)], [person("bob", 2)]), true);
  assert.equal(widensAudience([person("eve", 1)], [person("bob", 1)]), true);
  assert.equal(widensAudience([person("bob", 2)], [person("bob", 1)]), true);
  assert.equal(widensAudience([person("bob", 1)], [person("bob", 2)]), false);
  assert.equal(widensAudience([person("bob", 1)], [everyone(1)]), false);
  assert.equal(widensAudience([], []), false);
});
