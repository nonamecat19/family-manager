import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_ADDRESSES, normalizeAddress } from "./address.ts";

test("normalizes supplied controller addresses", () => {
  assert.equal(normalizeAddress(DEFAULT_ADDRESSES[0]), "BE:69:07:07:9F:08");
  assert.equal(normalizeAddress(DEFAULT_ADDRESSES[1]), "24:09:14:09:3F:04");
});

test("rejects malformed addresses", () => {
  assert.throws(() => normalizeAddress("BE:69:07:07:9F"));
  assert.throws(() => normalizeAddress("BE:69:07:07:9F:GG"));
});
