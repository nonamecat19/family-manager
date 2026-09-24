import assert from "node:assert/strict";
import { test } from "node:test";

import { audienceOf, changeAudience } from "./sharing.ts";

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

test("sharing with the family replaces individual shares and keeps an existing family one", () => {
  assert.deepEqual(changeAudience([bob], "family"), { grantFamily: true, revoke: ["b"] });
  assert.deepEqual(changeAudience([family], "family"), { grantFamily: false, revoke: [] });
});
