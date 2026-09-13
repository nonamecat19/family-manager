import assert from "node:assert/strict";
import test from "node:test";

import { normalizeAddress } from "./address.ts";
import { describeError, HomeError } from "./errors.ts";

test("app errors keep their key and native errors become a generic one", () => {
  assert.deepEqual(describeError(new HomeError("error.notFound", { params: { address: "AA" } })), {
    key: "error.notFound",
    params: { address: "AA" },
  });
  assert.deepEqual(describeError(new Error("Peripheral not found")), { key: "error.bluetooth" });
  assert.deepEqual(describeError("boom"), { key: "error.bluetooth" });
  assert.throws(() => normalizeAddress("nope"), { key: "error.address" });
});
